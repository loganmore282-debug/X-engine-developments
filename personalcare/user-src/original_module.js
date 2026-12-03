// PersonalCare backend, on the same Hostinger VPS as this frontend (pm2, port 3000
// behind nginx). api./app. are still different subdomains -- different
// browser origins -- so this host must stay in server.js's CORS allowlist.
// Same host as the page: the server answers under /k7x2 (nginx strips the prefix).
// No domain is baked in, so changing the host never needs a rebuild.
var API_BASE = '/k7x2';


// Every money amount elsewhere is always a whole shilling -- only a
// gift-code reward can ever carry cents (Round 137's randomized rewards,
// e.g. 123.39), so this used to Math.round() them away entirely before
// display. Now only shows decimals on a value that actually has them --
// everything else (deposits, withdrawals, prices, cashback) keeps its old,
// clean whole-number look with no changes needed at any call site.
// ── REGION (which country this app is running as) ──
//
// Owner: "l wanted other subdomain to fetch other country code and
// currency, ie fgdr.personalcare-platform.com in ugx, and country code changeable
// to other country or created, and another can be sfhd.personalcare-platform in
// KES shs, or any country created, also make when l can edit prices of each
// product and all settings as these of ugx."
//
// The SERVER decides which region this is, never the app: it comes back on
// /public/settings (the region that owns the hostname we were loaded from,
// so Sign Up reads in the right currency) and again on /account (the
// signed-in member's OWN region, which wins -- a member who opens another
// country's subdomain still sees their own currency, prices and number
// rules). Nothing here is ever sent back up; the server re-derives it on
// every request. See the REGIONS section in server.js.
//
// The values below are Uganda's, and they are also what an offline first
// paint uses -- so a cold start with no network still formats money and
// validates a phone number the way it always did.
var REGION = { key: 'ug', name: 'Uganda', currency: 'UGX', dialCode: '256', localLength: 9, prefixes: ['7'], utcOffsetMin: 180, isDefault: true, languages: ['en', 'lg', 'sw', 'fr'], defaultLang: 'en' };
function cur(){ return (typeof STATE !== 'undefined' && STATE && STATE.fx && STATE.fx.symbol) || (REGION && REGION.currency) || 'UGX'; }
// A member of another country (the server sends `fx` once the owner has set that country's rate): amounts arrive already in their money, in whole numbers.
function isForeign(){ return typeof STATE !== 'undefined' && !!STATE && !!STATE.country && STATE.country !== 'ug'; }
function regionName(){ return (REGION && REGION.name) || 'Uganda'; }
// "7XXXXXXXX" for Uganda -- the region's first allowed prefix padded out to
// its local length, used in the placeholders that show the shape to type.
function phoneHintBody(){
  const pfx = regionPrefixes();
  const lead = pfx.length ? pfx[0] : '';
  return lead + 'X'.repeat(Math.max(0, localLen() - lead.length));
}
function dial(){ return (REGION && REGION.dialCode) || '256'; }
function dialPlus(){ return '+' + dial(); }
function localLen(){ return Number(REGION && REGION.localLength) || 9; }
function regionPrefixes(){ return (REGION && Array.isArray(REGION.prefixes) ? REGION.prefixes.filter(Boolean) : []); }
// Applied from whichever response carried a region block. Only the fields
// the server actually sent are taken, so a server that is one deploy behind
// (no region in its replies at all) leaves Uganda's defaults standing
// instead of blanking the currency.
function applyRegion(r){
  paintRegionChrome();
  applyRegionLanguages();
}
// The bits of the SIGN-IN screen that name a country. Repainted from here,
// because the region arrives from the network AFTER that screen is already
// on display -- and the two dialling-code chips were static "+256" in the
// markup with nothing ever updating them, so every country's address showed
// Uganda's code. Reported: "why when you tap the other country domain,
// still returns the 256 on login and register".
//
// That was worse than a cosmetic slip: the chip is the ONLY thing telling a
// member which country the address he opened belongs to, so an address
// pointing at the wrong country looked completely normal right up until the
// password that had always worked was refused.
function paintRegionChrome(){
  try {
    paintAuthCountry();
    // The country and currency are NOT printed on the sign-in screen. They
    // were, briefly, as a way to make a wrongly-mapped address visible --
    // owner: "why showing the country and currency, that should not be
    // shown". The dialling-code chip above already differs per country, and
    // the address checker in the admin panel answers the same question
    // without putting operator diagnostics in front of members. Left in
    // place, blank, so nothing has to move if it is ever wanted again.
    for (const id of ['loginRegionNote', 'regRegionNote']) {
      const el = $(id);
      if (!el) continue;
      el.textContent = '';
      el.style.display = 'none';
    }
  } catch(_){}
}
// The last region this device saw, restored before the first paint so a
// returning member never sees Uganda's currency flash on a Kenyan phone
// while /public/settings is still in flight.

// ══════════════════════════════════════════════════════════════════════════
// LANGUAGES
// ══════════════════════════════════════════════════════════════════════════
// Owner: "add when can select languages of a country, so on login page of
// every subdomain of any country, at top right there is a button of language,
// it can change that very word depending on selected language ... Luganda,
// English, swahili, French ... make when l can select allowed languages of
// any specific country."
//
// WHICH SIX, AND WHY THESE TWO EXTRA. He named four. The other two are picked
// for the markets this platform can actually reach next, not for coverage
// counts:
//   - Kinyarwanda (rw) -- Rwanda, and close enough to Kirundi that Burundi
//     reads it. Two countries for one dictionary.
//   - Runyankole (nyn) -- western Uganda. Luganda is central Uganda's
//     language, not a national one; a Mbarara member reads it as a foreign
//     language, so "Uganda is covered" is only true with a second one.
// Deliberately NOT added: Amharic and Arabic. Both need a font this build does
// not ship (and Arabic needs a right-to-left layout pass across every screen),
// so either would arrive as boxes or a broken layout rather than as a
// language. Say the word and they become a project of their own.
//
// HOW IT WORKS, and why it is keyed on the ENGLISH SENTENCE rather than on
// codes like `login.button`:
//   - a string with no entry falls back to its own English, automatically.
//     There is no such thing as a missing-key placeholder reaching a member.
//   - adding a string to a screen costs nothing; it simply reads English
//     until somebody puts a row in the table below.
//   - and it makes the DOM sweep below possible, which is what gives this
//     real coverage without rewriting several hundred template literals.
var LANGS = [
  { code: 'en',  name: 'English',     native: 'English' },
  { code: 'lg',  name: 'Luganda',     native: 'Luganda' },
  { code: 'sw',  name: 'Swahili',     native: 'Kiswahili' },
  { code: 'fr',  name: 'French',      native: 'Français' },
  { code: 'rw',  name: 'Kinyarwanda', native: 'Ikinyarwanda' },
  { code: 'nyn', name: 'Runyankole',  native: 'Runyankore' },
];
var LANG_CODES = LANGS.map(l => l.code);
var LANG = 'en';
// What this country allows, from the region. Until the region lands it is
// English alone -- one option is not a choice, so the button stays hidden
// rather than flashing a list that is about to change.
var LANG_ALLOWED = ['en'];
var LANG_STORE_KEY = 'personalcare_lang';
// ── THE TABLE ──
// One row per English string: [english, lg, sw, fr, rw, nyn].
//
// AN EMPTY CELL MEANS "NOT TRANSLATED YET" AND FALLS BACK TO ENGLISH, AND
// THAT IS USED ON PURPOSE. A wrong word on a money screen is worse than an
// English one -- a member who reads "Withdraw" in English still withdraws,
// while a member who reads a mistranslation may do something else entirely.
// So where the right word was not certain the cell is left empty rather than
// filled with a guess. Swahili and French are complete; the three Bantu
// columns cover the words a member meets on every screen and should be read
// over by a native speaker before launch -- every correction is one cell in
// this table, nothing else moves.
//
// A cell that simply repeats its English is treated as empty by DICT, and
// test-languages.js FAILS one, so it must be left blank instead. French for
// "Messages" is "Messages" -- that cell is blank, because a filled cell is a
// claim somebody chose the word, and the two behave identically at runtime.
//
// Regenerated by apply-translations.py, which merges a translation answer in
// without ever letting a blank overwrite a filled cell -- so hand edits here
// survive a re-run, and this header is the only thing that has to be kept.
// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - BEGIN ====
// build-admin.js lifts these two tables into the admin bundle as well, and the
// panel then CONCATENATES its own rows onto them. That is not tidiness: the
// panel and the app say "Deposit", "Withdraw", "Save", "Cancel", "Settings",
// "Pending", "Failed" and a couple of hundred more words in common, and two
// hand-kept copies of those would drift word by word until the same button
// read differently on the two screens.
var LANG_ROWS = [
  // [english, lg, sw, fr, rw, nyn] -- an EMPTY cell means "not translated yet" and
  // falls back to English at runtime. Regenerated by apply-translations.py;
  // hand edits are kept, since a blank in an answer never overwrites a filled cell.
  ['Home', 'Awaka', 'Nyumbani', 'Accueil', 'Ahabanza', 'Omuka'],
  ['Products', 'Ebyamaguzi', 'Bidhaa', 'Produits', 'Ibicuruzwa', 'Ebyamaguzi'],
  ['My Products', 'Ebyange', 'Bidhaa Zangu', 'Mes Produits', 'Ibyanjye', 'Ebyangye'],
  ['Referral', 'Okuyita', 'Mwaliko', 'Parrainage', 'Gutumira', 'Okweta'],
  ['Team', 'Ekibiina', 'Timu', '\u00c9quipe', 'Itsinda', 'Ekibiina'],
  ['Account', 'Akawunti', 'Akaunti', 'Compte', 'Konti', 'Akaunti'],
  ['Deposit', 'Teeka Ssente', 'Weka Pesa', 'D\u00e9p\u00f4t', 'Kubitsa', 'Ta Sente'],
  ['Withdraw', 'Ggyamu Ssente', 'Toa Pesa', 'Retrait', 'Kubikuza', 'Ihamu Sente'],
  ['LOGIN', 'YINGIRA', 'INGIA', 'CONNEXION', 'INJIRA', 'TAAHA'],
  ['SIGN UP', 'WEEWANDIISE', 'JISAJILI', 'S\'INSCRIRE', 'IYANDIKISHE', 'YEEWANDIISE'],
  ['Log In', 'Yingira', 'Ingia', 'Connexion', 'Injira', 'Taaha'],
  ['Sign Up', 'Weewandiise', 'Jisajili', 'S\'inscrire', 'Iyandikishe', 'Yeewandiise'],
  ['Log Out', 'Fuluma', 'Toka', 'D\u00e9connexion', 'Sohoka', 'Shohoka'],
  ['Enter phone number', 'Wandiika ennamba ya ssimu', 'Weka namba ya simu', 'Entrez le num\u00e9ro de t\u00e9l\u00e9phone', 'Andika nimero ya telefone', 'Handiika enamba ya esimu'],
  ['Enter password', 'Wandiika ekisumuluzo', 'Weka nenosiri', 'Entrez le mot de passe', 'Andika ijambobanga', 'Handiika ekisumuruzo'],
  ['Remember me', 'Onjjukire', 'Nikumbuke', 'Se souvenir de moi', 'Unyibuke', 'Onyijuke'],
  ['Referral code', 'Koodi y\'Okuyita', 'Msimbo wa mwaliko', 'Code de parrainage', 'Kode yo gutumira', 'Koodi y\'Okweta'],
  ['Logging in\u2026', 'Oyingira\u2026', 'Inaingia\u2026', 'Connexion en cours\u2026', 'Urimo kwinjira\u2026', 'Nootaaha\u2026'],
  ['Creating your account\u2026', 'Tukolawo akawunti yo\u2026', 'Inatengeneza akaunti yako\u2026', 'Cr\u00e9ation de votre compte\u2026', 'Turimo gushyiraho konti yawe\u2026', 'Nitukora akaunti yaawe\u2026'],
  ['Wallet', 'Ensawo', 'Pochi', 'Portefeuille', 'Umufuka', 'Ensaho'],
  ['Messages', 'Obubaka', 'Ujumbe', '=', 'Ubutumwa', 'Obutumwa'],
  ['Transaction Statement', 'Ebiwandiiko bya Ssente', 'Rekodi ya Salio', 'Historique du solde', 'Amateka y\'amafaranga', 'Ebihandiiko bya Sente'],
  ['Rules and Regulations', '', '', '', '', ''],
  ['Login successful ✓', '', '', '', '', ''],
  ['Login Password', 'Ekisumuluzo ky\'Okuyingira', 'Nenosiri la Kuingia', 'Mot de passe de connexion', 'Ijambobanga ryo kwinjira', 'Ekisumuruzo ky\'Okutaaha'],
  ['Trade Password', 'Ekisumuluzo ky\'Okusuubula', 'Nenosiri la Malipo', 'Mot de passe de transaction', 'Ijambobanga ry\'ubucuruzi', 'Ekisumuruzo ky\'Okushuubura'],
  ['Download APP', 'Tikka APP', 'Pakua APP', 'T\u00e9l\u00e9charger l\'application', 'Kuramo APP', 'Tikka APP'],
  ['Lucky Wheel', 'Enkyukakyuka', 'Gurudumu', 'La Roue', 'Uruziga', 'Ekizengurutsi'],
  ['Language', 'Olulimi', 'Lugha', 'Langue', 'Ururimi', 'Orurimi'],
  ['SETTINGS', 'ENTEEKATEEKA', 'MIPANGILIO', 'PARAM\u00c8TRES', 'IGENAMITERERE', 'ENTEEKATEEKA'],
  ['Cancel', 'Sazaamu', 'Ghairi', 'Annuler', 'Hagarika', 'Sazamu'],
  ['Confirm', 'Kakasa', 'Thibitisha', 'Confirmer', 'Emeza', 'Hamya'],
  ['Submit', 'Weereza', 'Wasilisha', 'Envoyer', 'Ohereza', 'Oherereza'],
  ['Save', 'Tereka', 'Hifadhi', 'Enregistrer', 'Bika', 'Bika'],
  ['Copy', 'Koppa', 'Nakili', 'Copier', 'Koporora', 'Koppa'],
  ['Copied', 'Kikoppeddwa', 'Imenakiliwa', 'Copi\u00e9', 'Byakoporowe', 'Kikoppirwe'],
  ['Amount', 'Omuwendo', 'Kiasi', 'Montant', 'Ingano', 'Omuhendo'],
  ['Balance', 'Ebisigaddewo', 'Salio', 'Solde', 'Amafaranga asigaye', 'Esigaireho'],
  ['Buy Now', 'Gula Kati', 'Nunua Sasa', 'Acheter', 'Gura Ubu', 'Gura Hati'],
  ['Total Team', 'Ekibiina Kyonna', 'Timu Yote', '\u00c9quipe totale', 'Itsinda ryose', 'Ekibiina Kyona'],
  ['Commission Rate', 'Omuwendo gwa Kamisoni', 'Kiwango cha Kamisheni', 'Taux de commission', 'Igipimo cya komisiyo', 'Omuhendo gwa Kamisoni'],
  ['Level 1', 'Omutendera 1', 'Ngazi 1', 'Niveau 1', 'Urwego 1', 'Omurengo 1'],
  ['Level 2', 'Omutendera 2', 'Ngazi 2', 'Niveau 2', 'Urwego 2', 'Omurengo 2'],
  ['Level 3', 'Omutendera 3', 'Ngazi 3', 'Niveau 3', 'Urwego 3', 'Omurengo 3'],
  ['Purchase', 'Okugula', 'Manunuzi', 'Achat', 'Kugura', 'Okugura'],
  ['Total Purchase', 'Byonna By\'ogudde', 'Jumla ya Manunuzi', 'Achat total', 'Byose waguze', 'Byona Ebi Ogwire'],
  ['No members at this level yet.', 'Tewali bantu ku mutendera guno.', 'Bado hakuna wanachama katika ngazi hii.', 'Aucun membre \u00e0 ce niveau pour l\'instant.', 'Nta banyamuryango bari kuri uru rwego.', 'Tihariho bantu aha murengo ogu.'],
  ['Ongoing', 'Kigenda mu maaso', 'Inaendelea', 'En cours', 'Birakomeza', 'Nikigyenda omu maisho'],
  ['Matured', 'Kituukiridde', 'Imekamilika', 'Arriv\u00e9 \u00e0 terme', 'Byarangiye', 'Kihikire'],
  ['All', 'Byonna', 'Zote', 'Tout', 'Byose', 'Byona'],
  ['Select Amount', 'Londa Omuwendo', 'Chagua Kiasi', 'Choisissez le montant', 'Hitamo ingano', 'Toorana Omuhendo'],
  ['Payment Phone', 'Essimu y\'Okusasula', 'Simu ya Malipo', 'T\u00e9l\u00e9phone de paiement', 'Telefone yo kwishyura', 'Esimu y\'Okushashura'],
  ['Confirm Deposit', 'Kakasa Okuteeka Ssente', 'Thibitisha Kuweka Pesa', 'Confirmer le d\u00e9p\u00f4t', 'Emeza kubitsa', 'Hamya Okuta Sente'],
  ['Network error. Try again.', 'Yintaneeti erina ekizibu. Ddamu ogezeeko.', 'Hitilafu ya mtandao. Jaribu tena.', 'Erreur de r\u00e9seau. R\u00e9essayez.', 'Ikibazo cy\'umurongo. Ongera ugerageze.', 'Enetiweki eine ekizibu. Ogarukyemu.'],
  ['About', 'Ebikwata ku', 'Kuhusu', '\u00c0 propos', 'Ibyerekeye', 'Ebirikukwata aha'],
  ['Account:', 'Akawunti:', 'Akaunti:', 'Compte :', 'Konti:', 'Akaunti:'],
  ['Back', 'Ddayo', 'Rudi', 'Retour', 'Subira inyuma', 'Garuka'],
  ['Channel', 'Ekitundu', 'Chaneli', 'Canal', 'Umuyoboro', 'Ekitundu'],
  ['Click', 'Nyiga', 'Bonyeza', 'Cliquez', 'Kanda', 'Kanda'],
  ['Close', 'Ggalawo', 'Funga', 'Fermer', 'Funga', 'Kinga'],
  ['COLLECT', 'TWALA', 'CHUKUA', 'R\u00c9CUP\u00c9RER', 'FATA', 'TWARA'],
  ['Congratulations!', 'Tukusanyukidde!', 'Hongera!', 'F\u00e9licitations !', 'Turagushimira!', 'Tukushemereirwe!'],
  ['Daily', 'Buli lunaku', 'Kila siku', 'Quotidien', 'Buri munsi', 'Buri izooba'],
  ['Days', 'Ennaku', 'Siku', 'Jours', 'Iminsi', 'Ebiro'],
  ['Download', 'Tikka', 'Pakua', 'T\u00e9l\u00e9charger', 'Kuramo', 'Tikka'],
  ['Earned', 'Ofunye', 'Umepata', 'Gagn\u00e9', 'Wabonye', 'Otungire'],
  ['Loading', 'Kitegekebwa', 'Inapakia', 'Chargement', 'Birimo gupakirwa', 'Nikitegyekwa'],
  ['Loading...', 'Kitegekebwa...', 'Inapakia...', 'Chargement...', 'Birimo gupakirwa...', 'Nikitegyekwa...'],
  ['Loading\u2026', 'Kitegekebwa\u2026', 'Inapakia\u2026', 'Chargement\u2026', 'Birimo gupakirwa\u2026', 'Nikitegyekwa\u2026'],
  ['Price', 'Omuwendo', 'Bei', 'Prix', 'Igiciro', 'Omuhendo'],
  ['Recharge', 'Teeka Ssente', 'Weka Pesa', '=', 'Kubitsa', 'Ta Sente'],
  ['Refresh', 'Ddamu ogezeeko', 'Onyesha upya', 'Actualiser', 'Vugurura', 'Garukamu'],
  // Whole sentences that inline markup used to break into pieces. The block
  // pass keys on the flattened text, so these are written exactly as they
  // read on screen with the <b> taken out.
  ['Click "Refresh" to check if it is successful', 'Nyiga "Ddamu ogezeeko" okukebera oba kiwedde bulungi', 'Bonyeza "Onyesha upya" ili kuangalia kama imefanikiwa', 'Cliquez sur "Actualiser" pour vérifier si le paiement a abouti', 'Kanda "Vugurura" kugira ngo urebe ko byagenze neza', 'Kanda "Garukamu" kureeba yaaba ehikire gurungi'],
  ['*Filling in the wrong payment SMS/transaction ID will result in payment loss.', '*Okuwandiika obubaka oba nnamba y\u2019entambula ekyamu kirireetera ssente okubula.', '*Kujaza SMS au kitambulisho cha muamala kisicho sahihi kutasababisha upotevu wa fedha.', '*Saisir un SMS ou un identifiant de transaction incorrect entra\u00eenera la perte du paiement.', '*Kwandika SMS cyangwa indangamuntu y\u2019ubwishyu itari yo bizatuma amafaranga abura.', '*Okuhandiika obutumwa nari namba y\u2019okworeka ebitari byo nikireetera sente kuburaho.'],
  ['Service', 'Obuyambi', 'Huduma', '=', 'Serivisi', 'Obuhwezi'],
  ['SPIN', 'ZUNGUSA', 'ZUNGUSHA', 'TOURNER', 'ZUNGUZA', 'ZENGURUTSA'],
  ['Total', 'Omugatte', 'Jumla', '=', 'Igiteranyo', 'Byona hamwe'],
  ['LUCKY WHEEL', 'ENKYUKAKYUKA', 'GURUDUMU', 'LA ROUE', 'URUZIGA', 'EKIZENGURUTSI'],
  ['User', 'Omukozesa', 'Mtumiaji', 'Utilisateur', 'Ukoresha', 'Omukozesa'],
  ['Verify', 'Kakasa', 'Hakiki', 'V\u00e9rifier', 'Genzura', 'Hamya'],
  ['Welcome', 'Tukwaniriza', 'Karibu', 'Bienvenue', 'Murakaza neza', 'Mukaaze gye'],
  ['Account Holder', 'Nnannyini Akawunti', 'Mwenye Akaunti', 'Titulaire du compte', 'Nyir\'ikonti', 'Nyiini Akaunti'],
  ['Account Name:', 'Erinnya ku Akawunti:', 'Jina la Akaunti:', 'Nom du compte :', 'Izina rya konti:', 'Eiziina rya Akaunti:'],
  ['Amount paid:', 'Ssente ezisasuddwa:', 'Kiasi kilicholipwa:', 'Montant pay\u00e9 :', 'Amafaranga yishyuwe:', 'Sente ezishashuurwe:'],
  ['Available Balance', 'Ssente Eziriwo', 'Salio Lililopo', 'Solde disponible', 'Amafaranga ahari', 'Sente Eziriho'],
  ['Change language', 'Kyusa olulimi', 'Badilisha lugha', 'Changer de langue', 'Hindura ururimi', 'Hindura orurimi'],
  ['Coming Soon', 'Kijja mangu', 'Inakuja Hivi Karibuni', 'Bient\u00f4t disponible', 'Biraza vuba', 'Nibiija juba'],
  ['Confirm Withdraw', 'Kakasa Okuggyamu', 'Thibitisha Kutoa Pesa', 'Confirmer le retrait', 'Emeza kubikuza', 'Hamya Okwihamu'],
  ['Copy account', 'Koppa akawunti', 'Nakili akaunti', 'Copier le compte', 'Koporora konti', 'Koppa akaunti'],
  ['Copy link', 'Koppa lyanka', 'Nakili kiungo', 'Copier le lien', 'Koporora umurongo', 'Koppa orunyiriri'],
  ['Copy this', 'Koppa kino', 'Nakili hii', 'Copier ceci', 'Koporora ibi', 'Koppa eki'],
  ['Current Balance', 'Ssente Eziriwo Kati', 'Salio la Sasa', 'Solde actuel', 'Amafaranga ariho ubu', 'Sente Eziriho Hati'],
  ['Current streak', 'Ennaku z\'obutasalako', 'Mfululizo wa sasa', 'S\u00e9rie en cours', 'Umubare w\'iminsi ikurikiranye', 'Orukurato hati'],
  ['Customer Service', 'Obuyambi eri Abaguzi', 'Huduma kwa Wateja', 'Service client', 'Serivisi z\'abakiriya', 'Obuhwezi bw\'Abaguzi'],
  ['Daily Check-in', 'Okukyalira Buli Lunaku', 'Kuhudhuria Kila Siku', 'Pointage quotidien', 'Kwiyandikisha buri munsi', 'Okwoleka Buri Izooba'],
  ['Deposit Instructions', 'Ebiragiro by\'Okuteeka Ssente', 'Maelekezo ya Kuweka Pesa', 'Instructions de d\u00e9p\u00f4t', 'Amabwiriza yo kubitsa', 'Ebiragiro by\'Okuta Sente'],
  ['Edit Wallet', 'Kyusa Ensawo', 'Hariri Pochi', 'Modifier le portefeuille', 'Hindura umufuka', 'Hindura Ensaho'],
  ['Full name', 'Amannya gonna', 'Jina kamili', 'Nom complet', 'Amazina yose', 'Amaziina goona'],
  ['Go spin', 'Genda ozunguse', 'Nenda uzungushe', 'Aller tourner', 'Genda uzunguze', 'Genda ozengurutse'],
  ['Help Centre', 'Ekifo ky\'Obuyambi', 'Kituo cha Msaada', 'Centre d\'aide', 'Ikigo cy\'ubufasha', 'Ekicweka ky\'Obuhwezi'],
  ['Invitation Reward', 'Empeera y\'Okuyita', 'Zawadi ya Mwaliko', 'R\u00e9compense de parrainage', 'Igihembo cyo gutumira', 'Empeera y\'Okweta'],
  ['Join Channel', 'Yingira mu Kitundu', 'Jiunge na Chaneli', 'Rejoindre le canal', 'Injira mu muyoboro', 'Taaha omu Kitundu'],
  ['Loading activity\u2026', 'Tuleeta ebipya\u2026', 'Inapakia shughuli\u2026', 'Chargement de l\'activit\u00e9\u2026', 'Birimo gupakirwa\u2026', 'Nituleeta ebisya\u2026'],
  ['Mystery Treasure', 'Eky\'obugagga Ekyekusifu', 'Hazina ya Siri', 'Tr\u00e9sor myst\u00e8re', 'Ubutunzi bw\'ibanga', 'Obugaiga Obw\'ekyama'],
  ['OPEN CHEST', 'GGULAWO ESSANDUKU', 'FUNGUA SANDUKU', 'OUVRIR LE COFFRE', 'FUNGURA AGASANDUKU', 'IGURA ESANDUUKU'],
  ['Opening in', 'Kigguka mu', 'Inafunguka baada ya', 'Ouverture dans', 'Bifungura mu', 'Nikyiguka omu'],
  ['Payment Amount:', 'Omuwendo gw\'Okusasula:', 'Kiasi cha Malipo:', 'Montant du paiement :', 'Amafaranga yo kwishyura:', 'Omuhendo gw\'Okushashura:'],
  ['Payment completed?', 'Osasudde?', 'Malipo yamekamilika?', 'Paiement effectu\u00e9 ?', 'Wishyuye?', 'Oshashwire?'],
  ['Manual Pay', 'Okusasula n\'engalo', 'Malipo ya mkono', 'Paiement manuel', '', ''],
  ['Every day:', 'Buli lunaku:', 'Kila siku:', 'Chaque jour :', '', ''],
  ['free spin(s), given at 00:00.', 'okuzinga okw\'obwerere, kuweebwa ku 00:00.', 'mzunguko wa bure, hutolewa saa 00:00.', 'tour(s) gratuit(s), donné(s) à 00:00.', '', ''],
  ['Payment reminder', 'Ekijjukizo ky\'okusasula', 'Kikumbusho cha malipo', 'Rappel de paiement', 'Kwibutsa kwishyura', 'Ekijwekyezo ky\'okushashura'],
  ['Share URL', 'Gaba Lyanka', 'Shiriki Kiungo', 'Partager le lien', 'Sangiza umurongo', 'Gabana Orunyiriri'],
  ['Show password', 'Laga ekisumuluzo', 'Onyesha nenosiri', 'Afficher le mot de passe', 'Erekana ijambobanga', 'Yoreka ekisumuruzo'],
  ['Telegram Group', 'Ekibiina kya Telegram', 'Kikundi cha Telegram', 'Groupe Telegram', 'Itsinda rya Telegram', 'Ekibiina kya Telegram'],
  ['Total Amount:', 'Omugatte:', 'Jumla ya Kiasi:', 'Montant total :', 'Igiteranyo:', 'Byona hamwe:'],
  ['Total Earned', 'Byonna By\'ofunye', 'Jumla Uliyopata', 'Total gagn\u00e9', 'Byose wabonye', 'Byona Ebi Otungire'],
  ['Total Invested', 'Byonna By\'oteeseemu', 'Jumla Uliyowekeza', 'Total investi', 'Byose washoye', 'Byona Ebi Oteiremu'],
  ['TREASURE CHEST', 'ESSANDUKU LY\'OBUGAGGA', 'SANDUKU LA HAZINA', 'COFFRE AU TR\u00c9SOR', 'AGASANDUKU K\'UBUTUNZI', 'ESANDUUKU Y\'OBUGAIGA'],
  ['Wallet Account', 'Akawunti y\'Ensawo', 'Akaunti ya Pochi', 'Compte du portefeuille', 'Konti y\'umufuka', 'Akaunti y\'Ensaho'],
  ['Wallet Balance', 'Ssente mu Nsawo', 'Salio la Pochi', 'Solde du portefeuille', 'Amafaranga mu mufuka', 'Sente omu Nsaho'],
  ['Wallet Provider', 'Kkampuni y\'Ensawo', 'Mtoa Huduma wa Pochi', 'Op\u00e9rateur du portefeuille', 'Utanga serivisi y\'umufuka', 'Kampuni y\'Ensaho'],
  ['Wallet saved', 'Ensawo etereddwa', 'Pochi imehifadhiwa', 'Portefeuille enregistr\u00e9', 'Umufuka wabitswe', 'Ensaho ebiikirwe'],
  ['WhatsApp Group', 'Ekibiina kya WhatsApp', 'Kikundi cha WhatsApp', 'Groupe WhatsApp', 'Itsinda rya WhatsApp', 'Ekibiina kya WhatsApp'],
  ['WhatsApp Support', 'Obuyambi ku WhatsApp', 'Msaada wa WhatsApp', 'Assistance WhatsApp', 'Ubufasha kuri WhatsApp', 'Obuhwezi aha WhatsApp'],
  ['Withdrawal Instructions', 'Ebiragiro by\'Okuggyamu Ssente', 'Maelekezo ya Kutoa Pesa', 'Instructions de retrait', 'Amabwiriza yo kubikuza', 'Ebiragiro by\'Okwihamu Sente'],
  ['Withdrawal Wallet', 'Ensawo y\'Okuggyamu', 'Pochi ya Kutoa Pesa', 'Portefeuille de retrait', 'Umufuka wo kubikuza', 'Ensaho y\'Okwihamu'],
  ['You opened', 'Oggudde', 'Umefungua', 'Vous avez ouvert', 'Wafunguye', 'Oigwire'],
  ['You won', 'Owanguddemu', 'Umeshinda', 'Vous avez gagn\u00e9', 'Watsinze', 'Osingwire'],
  ['You\'ll receive:', 'Ojja kufuna:', 'Utapokea:', 'Vous recevrez :', 'Uzabona:', 'Noija kutunga:'],
  ['Your Wallet', 'Ensawo Yo', 'Pochi Yako', 'Votre portefeuille', 'Umufuka wawe', 'Ensaho Yaawe'],
  ['Account Holder Name', 'Erinnya lya Nnannyini Akawunti', 'Jina la Mwenye Akaunti', 'Nom du titulaire du compte', 'Izina rya nyir\'ikonti', 'Eiziina rya Nyiini Akaunti'],
  ['Confirm Login Password', 'Kakasa Ekisumuluzo ky\'Okuyingira', 'Thibitisha Nenosiri la Kuingia', 'Confirmez le mot de passe de connexion', 'Emeza ijambobanga ryo kwinjira', 'Hamya Ekisumuruzo ky\'Okutaaha'],
  ['Confirm New Password', 'Kakasa Ekisumuluzo Ekiggya', 'Thibitisha Nenosiri Jipya', 'Confirmez le nouveau mot de passe', 'Emeza ijambobanga rishya', 'Hamya Ekisumuruzo Ekisya'],
  ['COPY & PAY', 'KOPPA OSASULE', 'NAKILI NA LIPA', 'COPIER ET PAYER', 'KOPORORA WISHYURE', 'KOPPA OSHASHURE'],
  ['Copy account name', 'Koppa erinnya ly\'akawunti', 'Nakili jina la akaunti', 'Copier le nom du compte', 'Koporora izina rya konti', 'Koppa eiziina rya akaunti'],
  ['Copy Invite Link', 'Koppa Lyanka ly\'Okuyita', 'Nakili Kiungo cha Mwaliko', 'Copier le lien d\'invitation', 'Koporora umurongo wo gutumira', 'Koppa Orunyiriri rw\'Okweta'],
  ['Could not copy', 'Tekikoppeddwa', 'Imeshindwa kunakili', 'Copie impossible', 'Ntibyashobotse gukoporora', 'Tikikoppirwe'],
  ['Enter your password.', 'Wandiika ekisumuluzo kyo.', 'Weka nenosiri lako.', 'Entrez votre mot de passe.', 'Andika ijambobanga ryawe.', 'Handiika ekisumuruzo kyaawe.'],
  ['How it works', 'Engeri gye kikolamu', 'Jinsi inavyofanya kazi', 'Comment \u00e7a marche', 'Uko bikora', 'Oku kirikukora'],
  ['Login password changed', 'Ekisumuluzo ky\'okuyingira kikyusiddwa', 'Nenosiri la kuingia limebadilishwa', 'Mot de passe de connexion modifi\u00e9', 'Ijambobanga ryo kwinjira ryahinduwe', 'Ekisumuruzo ky\'okutaaha kihindwiirwe'],
  ['New Login Password', 'Ekisumuluzo Ekiggya eky\'Okuyingira', 'Nenosiri Jipya la Kuingia', 'Nouveau mot de passe de connexion', 'Ijambobanga rishya ryo kwinjira', 'Ekisumuruzo Ekisya ky\'Okutaaha'],
  ['No messages yet.', 'Tewali bubaka.', 'Hakuna ujumbe bado.', 'Aucun message pour l\'instant.', 'Nta butumwa buraboneka.', 'Tihariho butumwa.'],
  ['No more data', 'Tewali birala', 'Hakuna data zaidi', 'Plus de donn\u00e9es', 'Nta bindi bihari', 'Tihariho bindi'],
  ['No products yet.', 'Tewali byamaguzi.', 'Hakuna bidhaa bado.', 'Aucun produit pour l\'instant.', 'Nta bicuruzwa biraboneka.', 'Tihariho byamaguzi.'],
  ['Nothing here yet.', 'Tewali kantu wano.', 'Hakuna kitu hapa bado.', 'Rien ici pour l\'instant.', 'Nta kintu kiraboneka hano.', 'Tihariho kintu hanu.'],
  ['Old Login Password', 'Ekisumuluzo Ekikadde eky\'Okuyingira', 'Nenosiri la Zamani la Kuingia', 'Ancien mot de passe de connexion', 'Ijambobanga rya kera ryo kwinjira', 'Ekisumuruzo Ekikuru ky\'Okutaaha'],
  ['Open treasure chest', 'Ggulawo essanduku ly\'obugagga', 'Fungua sanduku la hazina', 'Ouvrir le coffre au tr\u00e9sor', 'Fungura agasanduku k\'ubutunzi', 'Igura esanduuku y\'obugaiga'],
  ['Processing your deposit', 'Tukola ku ssente zo', 'Tunashughulikia malipo yako', 'Traitement de votre recharge', 'Turimo gutunganya ubwishyu bwawe', 'Nitukora aha sente zaawe'],
  // Owner asked directly why the deposit-status screen "only changes small
  // things" under a non-English language -- these three status titles are
  // the reason: the screen was rewritten (numbered steps, new copy) without
  // these ever being added here, so every status past the first one has
  // been silently falling back to English regardless of language. Luganda/
  // Kinyarwanda/Runyankole left blank on the two rows below where the
  // nuance was not certain enough to commit, same policy this table
  // already states at its own top -- built from vocabulary already vetted
  // elsewhere in this table ('Confirmed'/'kakasibwa' family, 'Failed'/
  // 'not confirmed yet'), not guessed fresh, but still needs a native read
  // before launch like the rest of this table's Bantu columns do.
  ['Payment confirmed', 'Okusasula Kukakasiddwa', 'Malipo Yamethibitishwa', 'Paiement confirm\u00e9', 'Kwishyura Byemejwe', 'Okushashura Kwahamiziibwe'],
  ['Payment not completed', 'Okusasula Tekuwedde', 'Malipo Hayajakamilika', 'Paiement non termin\u00e9', 'Kwishyura Ntibyarangiye', 'Okushashura Tikwahikire'],
  ['Remaining to Earn', 'Ebisigadde Okufuna', 'Kilichobaki Kupata', 'Reste \u00e0 gagner', 'Bisigaye kubona', 'Ebisigaire Okutunga'],
  ['SAVE LOGIN PASSWORD', 'TEREKA EKISUMULUZO KY\'OKUYINGIRA', 'HIFADHI NENOSIRI LA KUINGIA', 'ENREGISTRER LE MOT DE PASSE', 'BIKA IJAMBOBANGA RYO KWINJIRA', 'BIIKA EKISUMURUZO KY\'OKUTAAHA'],
  ['Select Payment Method', 'Londa Engeri y\'Okusasula', 'Chagua Njia ya Malipo', 'Choisissez le mode de paiement', 'Hitamo uburyo bwo kwishyura', 'Toorana Omuringo gw\'Okushashura'],
  ['Select wallet provider', 'Londa kkampuni y\'ensawo', 'Chagua mtoa huduma wa pochi', 'Choisissez l\'op\u00e9rateur du portefeuille', 'Hitamo utanga serivisi y\'umufuka', 'Toorana kampuni y\'ensaho'],
  ['Tap to retry', 'Nyiga oddemu ogezeeko', 'Gusa ujaribu tena', 'Appuyez pour r\u00e9essayer', 'Kanda wongere ugerageze', 'Kanda ogarukyemu'],
  ['Transaction expires later', 'Okusasula kuggwaako oluvannyuma', 'Muamala utaisha baadaye', 'La transaction expire plus tard', 'Ubwishyu buzarangira nyuma', 'Okushashura nikuhwaho bwanyima'],
  ['Your payment account:', 'Akawunti yo ey\'okusasula:', 'Akaunti yako ya malipo:', 'Votre compte de paiement :', 'Konti yawe yo kwishyura:', 'Akaunti yaawe y\'okushashura:'],
  ['account and make payment', 'akawunti osasule', 'akaunti na ulipe', 'compte et effectuez le paiement', 'konti maze wishyure', 'akaunti oshashure'],
  ['Already have an account?', 'Olina dda akawunti?', 'Tayari una akaunti?', 'Vous avez d\u00e9j\u00e0 un compte ?', 'Usanzwe ufite konti?', 'Oine akaunti?'],
  ['Enter a valid amount', 'Wandiika omuwendo omutuufu', 'Weka kiasi sahihi', 'Entrez un montant valide', 'Andika ingano nyayo', 'Handiika omuhendo ogurikwecwera'],
  ['Enter a valid amount.', 'Wandiika omuwendo omutuufu.', 'Weka kiasi sahihi.', 'Entrez un montant valide.', 'Andika ingano nyayo.', 'Handiika omuhendo ogurikwecwera.'],
  ['Enter treasure chest key', 'Wandiika ekisumuluzo ky\'essanduku', 'Weka ufunguo wa sanduku la hazina', 'Entrez la cl\u00e9 du coffre au tr\u00e9sor', 'Andika urufunguzo rw\'agasanduku', 'Handiika ekishumuruzo ky\'esanduuku'],
  ['Recharge time: 7*24 hours.', 'Osobola okuteeka ssente essaawa 24, ennaku 7.', 'Muda wa kuweka pesa: saa 24, siku 7.', 'Recharge disponible 24 h/24, 7 j/7.', 'Ushobora kubitsa amasaha 24 ku munsi, iminsi 7.', 'Nobaasa kuta sente eshaaha 24, ebiro 7.'],
  ['Select your wallet provider.', 'Londa kkampuni y\'ensawo yo.', 'Chagua mtoa huduma wa pochi yako.', 'Choisissez l\'op\u00e9rateur de votre portefeuille.', 'Hitamo utanga serivisi y\'umufuka wawe.', 'Toorana kampuni y\'ensaho yaawe.'],
  ['Bind your wallet before withdrawing.', 'Teekawo ensawo yo nga tonnaggyamu ssente.', 'Sajili pochi yako kabla ya kutoa pesa.', 'Enregistrez votre portefeuille avant de retirer.', 'Andikisha umufuka wawe mbere yo kubikuza.', 'Taho ensaho yaawe otakaihiremu sente.'],
  ['Choose PAY-A or PAY B', 'Londa PAY-A oba PAY B', 'Chagua PAY-A au PAY B', 'Choisissez PAY-A ou PAY B', 'Hitamo PAY-A cyangwa PAY B', 'Toorana PAY-A nari PAY B'],
  ['Click to refresh the results.', 'Nyiga oddemu olabe ebivudde mu.', 'Bonyeza ili kuonyesha matokeo upya.', 'Cliquez pour actualiser les r\u00e9sultats.', 'Kanda kugira ngo uvugurure ibisubizo.', 'Kanda ogarukyemu oreebe ebyarugiremu.'],
  ['Could not load your plans.', 'Tetusobodde kuggya nteekateeka zo.', 'Imeshindwa kupakia mipango yako.', 'Impossible de charger vos plans.', 'Ntibyashobotse gupakira gahunda zawe.', 'Tikibaasiki kureeta enteekateeka zaawe.'],
  ['Daily spin & bonus wins', 'Okuzungusa buli lunaku n\'ebirabo', 'Kuzungusha kila siku na zawadi', 'Tour quotidien et gains bonus', 'Kuzunguza buri munsi n\'ibihembo', 'Okuzengurutsa buri izooba n\'ebirabo'],
  ['Enter the account holder name.', 'Wandiika erinnya lya nnannyini akawunti.', 'Weka jina la mwenye akaunti.', 'Entrez le nom du titulaire du compte.', 'Andika izina rya nyir\'ikonti.', 'Handiika eiziina rya nyiini akaunti.'],
  ['Enter your current login password.', 'Wandiika ekisumuluzo kyo eky\'okuyingira ekiriwo kati.', 'Weka nenosiri lako la sasa la kuingia.', 'Entrez votre mot de passe de connexion actuel.', 'Andika ijambobanga ryawe ryo kwinjira urimo gukoresha.', 'Handiika ekisumuruzo kyaawe ky\'okutaaha ekiriho hati.'],
  ['Insufficient balance, redirecting to deposit\u2026', 'Ssente tezimala, tukutwala ku kuteeka ssente\u2026', 'Salio halitoshi, tunakupeleka kuweka pesa\u2026', 'Solde insuffisant, redirection vers le d\u00e9p\u00f4t\u2026', 'Amafaranga ntahagije, turimo kukujyana mu kubitsa\u2026', 'Sente tizihikire, nituukutwara aha kuta sente\u2026'],
  ['Please enter your payment account', 'Wandiika akawunti yo ey\'okusasula', 'Tafadhali weka akaunti yako ya malipo', 'Veuillez saisir votre compte de paiement', 'Nyamuneka andika konti yawe yo kwishyura', 'Handiika akaunti yaawe y\'okushashura'],
  ['Please select a payment method', 'Londa engeri y\'okusasula', 'Tafadhali chagua njia ya malipo', 'Veuillez choisir un mode de paiement', 'Nyamuneka hitamo uburyo bwo kwishyura', 'Toorana omuringo gw\'okushashura'],
  ['Please select the operator first', 'Sooka olonde kkampuni', 'Tafadhali chagua mtoa huduma kwanza', 'Veuillez d\'abord choisir l\'op\u00e9rateur', 'Nyamuneka banza uhitemo utanga serivisi', 'Banza otoorane kampuni'],
  ['Send us your payment message', 'Tuweereze obubaka bw\'okusasula', 'Tutumie ujumbe wa malipo yako', 'Envoyez-nous votre message de paiement', 'Twoherereze ubutumwa bw\'ubwishyu bwawe', 'Otwohereze obutumwa bw\'okushashura'],
  ['Showing your most recent records', 'Tulaga ebiwandiiko byo ebisembyeyo', 'Tunaonyesha rekodi zako za hivi karibuni', 'Affichage de vos enregistrements les plus r\u00e9cents', 'Twerekana amateka yawe ya vuba', 'Nituyoreka ebihandiiko byaawe ebya hati'],
  ['Buying products earns you extra spins.', 'Okugula ebyamaguzi kukuwa okuzungusa okulala.', 'Kununua bidhaa kunakupa nafasi zaidi za kuzungusha.', 'Acheter des produits vous donne des tours suppl\u00e9mentaires.', 'Kugura ibicuruzwa bikugeza ku mahirwe yo kuzunguza.', 'Okugura ebyamaguzi nikikuha okuzengurutsa okundi.'],
  ['Enter a valid wallet account number.', 'Wandiika ennamba ya akawunti y\'ensawo entuufu.', 'Weka namba sahihi ya akaunti ya pochi.', 'Entrez un num\u00e9ro de compte de portefeuille valide.', 'Andika nimero nyayo ya konti y\'umufuka.', 'Handiika enamba ya akaunti y\'ensaho erikwecwera.'],
  ['Login Password (at least 6 characters)', 'Ekisumuluzo ky\'Okuyingira (obutasingako bubonero 6)', 'Nenosiri la Kuingia (angalau herufi 6)', 'Mot de passe de connexion (6 caract\u00e8res minimum)', 'Ijambobanga ryo kwinjira (nibura inyuguti 6)', 'Ekisumuruzo ky\'Okutaaha (obukiri bubonero 6)'],
  ['No channel link is set yet.', 'Tewannabaawo lyanka lya kitundu.', 'Hakuna kiungo cha chaneli kilichowekwa bado.', 'Aucun lien de canal n\'est encore d\u00e9fini.', 'Nta murongo w\'umuyoboro urashyirwaho.', 'Tihariho orunyiriri rw\'ekitundu.'],
  ['Please enter the treasure chest key', 'Wandiika ekisumuluzo ky\'essanduku ly\'obugagga', 'Tafadhali weka ufunguo wa sanduku la hazina', 'Veuillez saisir la cl\u00e9 du coffre au tr\u00e9sor', 'Nyamuneka andika urufunguzo rw\'agasanduku k\'ubutunzi', 'Handiika ekishumuruzo ky\'esanduuku y\'obugaiga'],
  ['Please enter your actual payment account', 'Wandiika akawunti yo ey\'okusasula ey\'amazima', 'Tafadhali weka akaunti halisi utakayotumia kulipa', 'Veuillez saisir le compte de paiement que vous utiliserez r\u00e9ellement', 'Nyamuneka andika konti nyayo uzakoresha wishyura', 'Handiika akaunti yaawe y\'okushashura ey\'amazima'],
  ['Recharges are not available right now.', 'Okuteeka ssente tekusoboka kati.', 'Kuweka pesa hakupatikani kwa sasa.', 'Les recharges ne sont pas disponibles pour le moment.', 'Kubitsa ntibishoboka muri iki gihe.', 'Okuta sente tikirikubaasika hati.'],
  ['to check if it is successful', 'okukebera oba kigenze bulungi', 'ili kuangalia kama imefanikiwa', 'pour v\u00e9rifier si le paiement a r\u00e9ussi', 'kugira ngo urebe niba byagenze neza', 'kureeba yaaba kigyenzire gye'],
  ['Winnings go straight into your wallet.', 'Ebiwangulwa bigenda butereevu mu nsawo yo.', 'Ushindi huingia moja kwa moja kwenye pochi yako.', 'Les gains vont directement dans votre portefeuille.', 'Ibyo watsindiye bijya ako kanya mu mufuka wawe.', 'Ebi osiingwire nibigyenda butunu omu nsaho yaawe.'],
  ['Approve the payment to complete your deposit.', 'Kkiriza okusasula omalirize okuteeka ssente.', 'Idhinisha malipo ili kukamilisha kuweka pesa.', 'Approuvez le paiement pour terminer votre recharge.', 'Emeza ubwishyu kugira ngo urangize kubitsa.', 'Ikiriza okushashura omarizeho okuta sente.'],
  ['Check your phone for the payment prompt.', 'Kebera essimu yo olabe obubaka bw\'okusasula.', 'Angalia simu yako kwa ujumbe wa malipo.', 'V\u00e9rifiez votre t\u00e9l\u00e9phone pour la demande de paiement.', 'Reba kuri telefone yawe ubutumwa bwo kwishyura.', 'Reeba esimu yaawe oreebe obutumwa bw\'okushashura.'],
  ['Enter the mobile money number to charge.', 'Wandiika ennamba ya mobile money gy\'oggyako ssente.', 'Weka namba ya mobile money itakayotozwa.', 'Entrez le num\u00e9ro mobile money \u00e0 d\u00e9biter.', 'Andika nimero ya mobile money izakurwaho amafaranga.', 'Handiika enamba ya mobile money ei orikwihaho sente.'],
  ['Enter your key to unlock the reward', 'Wandiika ekisumuluzo kyo oggulewo empeera', 'Weka ufunguo wako ili kufungua zawadi', 'Entrez votre cl\u00e9 pour d\u00e9bloquer la r\u00e9compense', 'Andika urufunguzo rwawe ufungure igihembo', 'Handiika ekishumuruzo kyaawe oshumuurure empeera'],
  ['Password must be at least 6 characters.', 'Ekisumuluzo kiteekwa okuba n\'obubonero obutasinga mu 6.', 'Nenosiri lazima liwe na angalau herufi 6.', 'Le mot de passe doit comporter au moins 6 caract\u00e8res.', 'Ijambobanga rigomba kuba rifite nibura inyuguti 6.', 'Ekisumuruzo kishemereire kugira obubonero obukiri 6.'],
  ['Please do not save old account recharge.', 'Tokozesa kawunti ya dda okuteeka ssente.', 'Tafadhali usitumie akaunti ya zamani kuweka pesa.', 'N\'utilisez pas un ancien compte pour la recharge.', 'Nyamuneka ntugakoreshe konti ya kera wishyura.', 'Otakozesa akaunti ya ira okuta sente.'],
  ['The mobile phone number format is incorrect', 'Ennamba ya ssimu tewandiikiddwa bulungi', 'Muundo wa namba ya simu si sahihi', 'Le format du num\u00e9ro de t\u00e9l\u00e9phone est incorrect', 'Imiterere ya nimero ya telefone si nyayo', 'Enamba ya esimu tehandiikirwe gye'],
  ['The two login passwords do not match.', 'Ebisumuluzo ebibiri eby\'okuyingira tebifaanagana.', 'Manenosiri mawili ya kuingia hayafanani.', 'Les deux mots de passe de connexion ne correspondent pas.', 'Amagambobanga yombi yo kwinjira ntahuye.', 'Ebisumuruzo bibiri by\'okutaaha tibirikushushana.'],
  ['The two new passwords do not match.', 'Ebisumuluzo ebiggya ebibiri tebifaanagana.', 'Manenosiri mawili mapya hayafanani.', 'Les deux nouveaux mots de passe ne correspondent pas.', 'Amagambobanga mashya yombi ntahuye.', 'Ebisumuruzo bibiri ebisya tibirikushushana.'],
  ['Earn daily wages by inviting members to invest.', 'Funa ssente buli lunaku ng\'oyita abantu okuteekamu ssente.', 'Pata malipo kila siku kwa kualika wengine kuwekeza.', 'Gagnez chaque jour en invitant des membres \u00e0 investir.', 'Injiza amafaranga buri munsi utumira abandi gushora.', 'Tunga sente buri izooba oyeta abantu kuteeramu sente.'],
  ['One free spin every day, resetting at midnight.', 'Okuzungusa kumu kwa bwereere buli lunaku, nga kuddamu ku ttumbi.', 'Nafasi moja ya bure ya kuzungusha kila siku, inarudia usiku wa manane.', 'Un tour gratuit chaque jour, r\u00e9initialis\u00e9 \u00e0 minuit.', 'Kuzunguza rimwe ku buntu buri munsi, bisubirana saa sita z\'ijoro.', 'Okuzengurutsa rumwe okw\'obusa buri izooba, nikugarukamu aha kiro.'],
  ['Paste the payment SMS or transaction ID first', 'Sooka oteeke obubaka bw\'okusasula oba nnamba y\'okusasula', 'Kwanza bandika SMS ya malipo au namba ya muamala', 'Collez d\'abord le SMS de paiement ou l\'identifiant de la transaction', 'Banza ushyiremo SMS y\'ubwishyu cyangwa nimero y\'ubwishyu', 'Banza ota obutumwa bw\'okushashura nari enamba y\'okushashura'],
  ['Invite friends. Earn when they buy their first product.', 'Yita mikwano gyo. Ofuna ssente nga bagudde ekyamaguzi kyabwe ekisooka.', 'Alika marafiki. Unapata pesa wanaponunua bidhaa yao ya kwanza.', 'Invitez vos amis. Gagnez lorsqu\'ils ach\u00e8tent leur premier produit.', 'Tumira inshuti. Winjiza amafaranga igihe baguze igicuruzwa cyabo cya mbere.', 'Yeta abanywani baawe. Notunga sente ku barikugura ekyamaguzi kyabo eky\'okubanza.'],
  ['Share your link, create your wealth, improve your life.', 'Gaba lyanka lyo, okole obugagga bwo, otereeze obulamu bwo.', 'Shiriki kiungo chako, jenga utajiri wako, boresha maisha yako.', 'Partagez votre lien, b\u00e2tissez votre richesse, am\u00e9liorez votre vie.', 'Sangiza umurongo wawe, wubake ubutunzi bwawe, unoze ubuzima bwawe.', 'Gabana orunyiriri rwaawe, okore obugaiga bwaawe, otebeekanise amagara gaawe.'],
  ['We\'re getting ready. Come back once the countdown ends.', 'Tukyeteekateeka. Komawo essaawa bwe zinaggwaako.', 'Tunajiandaa. Rudi hesabu ya kurudi nyuma itakapoisha.', 'Nous nous pr\u00e9parons. Revenez \u00e0 la fin du compte \u00e0 rebours.', 'Turimo kwitegura. Garuka igihe kubara kuzarangira.', 'Nitweteekateeka. Garuka obu obwire burihwaho.'],
  ['Your new password must be at least 6 characters.', 'Ekisumuluzo kyo ekiggya kiteekwa okuba n\'obubonero obutasinga mu 6.', 'Nenosiri lako jipya lazima liwe na angalau herufi 6.', 'Votre nouveau mot de passe doit comporter au moins 6 caract\u00e8res.', 'Ijambobanga ryawe rishya rigomba kuba rifite nibura inyuguti 6.', 'Ekisumuruzo kyaawe ekisya kishemereire kugira obubonero obukiri 6.'],
  ['If deposit is not received, please contact TG customer service.', 'Ssente bwe zitatuuka, tuukirira obuyambi ku TG.', 'Ikiwa malipo hayajapokelewa, tafadhali wasiliana na huduma kwa wateja kwenye TG.', 'Si le d\u00e9p\u00f4t n\'est pas re\u00e7u, contactez le service client sur TG.', 'Niba amafaranga atakiriwe, nyamuneka vugana na serivisi z\'abakiriya kuri TG.', 'Sente ku zitarikuhika, otukirire obuhwezi aha TG.'],
  ['The payment is expected to be successful in 2-10 minutes.', 'Okusasula kusuubirwa okuggwa mu ddakiika 2-10.', 'Malipo yanatarajiwa kukamilika ndani ya dakika 2-10.', 'Le paiement devrait aboutir en 2 \u00e0 10 minutes.', 'Ubwishyu buteganyijwe kurangira mu minota 2-10.', 'Okushashura nikwetegyerezibwa kuhwa omu dakiika 2-10.'],
  ['Your new password must be different from the old one.', 'Ekisumuluzo kyo ekiggya kiteekwa okuba ekitali kye kikadde.', 'Nenosiri lako jipya lazima liwe tofauti na la zamani.', 'Votre nouveau mot de passe doit \u00eatre diff\u00e9rent de l\'ancien.', 'Ijambobanga ryawe rishya rigomba gutandukana n\'irya kera.', 'Ekisumuruzo kyaawe ekisya kishemereire kuba ekitari kiri ekikuru.'],
  ['Customer service is not set up yet. Please try again later.', 'Obuyambi eri abaguzi tebunnateekebwawo. Ddamu ogezeeko oluvannyuma.', 'Huduma kwa wateja haijawekwa bado. Tafadhali jaribu tena baadaye.', 'Le service client n\'est pas encore configur\u00e9. R\u00e9essayez plus tard.', 'Serivisi z\'abakiriya ntiziratunganywa. Nyamuneka ongera ugerageze nyuma.', 'Obuhwezi bw\'abaguzi tiburateebwaho. Ogarukyemu bwanyima.'],
  ['Your balance will be updated automatically once the payment is confirmed.', 'Ssente zo zijja kukyusibwa zokka okusasula bwe kunaakakasibwa.', 'Salio lako litasasishwa lenyewe mara malipo yatakapothibitishwa.', 'Votre solde sera mis \u00e0 jour automatiquement d\u00e8s la confirmation du paiement.', 'Amafaranga yawe azavugururwa wenyine ubwishyu bumaze kwemezwa.', 'Sente zaawe nizihindurwa zoonka okushashura ku kurihamibwa.'],
  ['Not confirmed yet. Approve the payment prompt on your phone, then tap Verify again.', 'Tekunnakakasibwa. Kkiriza obubaka bw\'okusasula ku ssimu yo, oluvannyuma oddemu onyige Kakasa.', 'Bado hayajathibitishwa. Idhinisha ujumbe wa malipo kwenye simu yako, kisha gusa Hakiki tena.', 'Pas encore confirm\u00e9. Approuvez la demande de paiement sur votre t\u00e9l\u00e9phone, puis appuyez de nouveau sur V\u00e9rifier.', 'Ntibiremezwa. Emeza ubutumwa bwo kwishyura kuri telefone yawe, hanyuma wongere ukande Genzura.', 'Tikirahamibwa. Ikiriza obutumwa bw\'okushashura aha simu yaawe, bwanyima ogarukyemu okande Hamya.'],
  ['Install it on your phone for faster access, and open it straight from your home screen.', 'Giteeke ku ssimu yo osobole okugituukako mangu, era ogigulewo butereevu okuva ku ntikko ya ssimu yo.', 'Isakinishe kwenye simu yako ili kuifikia haraka, na uifungue moja kwa moja kutoka skrini ya nyumbani.', 'Installez-la sur votre t\u00e9l\u00e9phone pour un acc\u00e8s plus rapide, et ouvrez-la directement depuis votre \u00e9cran d\'accueil.', 'Yishyire kuri telefone yawe kugira ngo uyigereho vuba, unayifungure uhereye ku rupapuro rwawe rw\'ibanze.', 'Giteere aha simu yaawe obaase kugihikaho juba, kandi ogyigure butunu kuruga aha karatasi kaawe ak\'okubanza.'],
  ['Please fill in your payment account accurately, incorrect filling may result in the loss of the transferred funds.', 'Wandiika akawunti yo ey\'okusasula obulungi; bw\'ogiwandiika obubi osobola okufiirwa ssente z\'oweerezza.', 'Tafadhali jaza akaunti yako ya malipo kwa usahihi; ukikosea unaweza kupoteza pesa ulizotuma.', 'Veuillez saisir votre compte de paiement avec exactitude ; une erreur peut entra\u00eener la perte des fonds transf\u00e9r\u00e9s.', 'Nyamuneka andika konti yawe yo kwishyura neza; ukosheje ushobora gutakaza amafaranga wohereje.', 'Handiika akaunti yaawe y\'okushashura gye; ku orikuhandiika kubi noobaasa kufeerwa sente ezi ohereize.'],
  ['Please fill in your payment method and the actual payment account you will use to make the payment.', 'Wandiika engeri y\'okusasula n\'akawunti ey\'amazima gy\'onookozesa okusasula.', 'Tafadhali jaza njia ya malipo na akaunti halisi utakayotumia kulipa.', 'Veuillez indiquer votre mode de paiement et le compte que vous utiliserez r\u00e9ellement pour payer.', 'Nyamuneka andika uburyo bwo kwishyura na konti nyayo uzakoresha wishyura.', 'Handiika omuringo gw\'okushashura n\'akaunti ey\'amazima ei orikwija kukozesa okushashura.'],
  ['Paste the whole confirmation message your phone received after you sent the money. Our team checks it and credits your balance.', 'Teeka obubaka bwonna obwakakasa obwatuuse ku ssimu yo nga omaze okusindika ssente. Ekibiina kyaffe kibukebera ne bakuteekera ssente.', 'Bandika ujumbe wote wa uthibitisho uliopokelewa kwenye simu yako baada ya kutuma pesa. Timu yetu itauangalia na kuongeza salio lako.', 'Collez l\'int\u00e9gralit\u00e9 du message de confirmation re\u00e7u sur votre t\u00e9l\u00e9phone apr\u00e8s l\'envoi de l\'argent. Notre \u00e9quipe le v\u00e9rifie et cr\u00e9dite votre solde.', 'Shyiramo ubutumwa bwose bwo kwemeza telefone yawe yakiriye nyuma yo kohereza amafaranga. Ikipe yacu irabusuzuma maze ikongera amafaranga yawe.', 'Ota obutumwa bwona obw\'okuhamya obu esimu yaawe eyakiire bwanyima y\'okutuma sente. Ekibiina kyaitu nikibureeba kandi bakakwongyeza sente.'],
  // ── Added by add-i18n-coverage.py after measuring the real screens ──
  // Everything below was found by find-untranslated.py driving the built
  // app in Swahili and reading back every visible text node -- not by a
  // regex over the sources, which is how they were missed in the first
  // place. 'Failed' and 'Paid' are the two the owner named himself.
  ['Paid', 'Kisasuddwa', 'Imelipwa', 'Payé', 'Byishyuwe', 'Kishashwirwe'],
  ['Failed', 'Kigaanye', 'Imeshindwa', 'Échoué', 'Byanze', 'Kyaremeire'],
  ['Pending', 'Kilindirira', 'Inasubiri', 'En attente', 'Birategerejwe', 'Nikitegyereza'],
  ['Active', 'Kikola', 'Inaendelea', 'En cours', 'Birakomeza', 'Nikikora'],
  ['Completed', 'Kiwedde', 'Imekamilika', 'Terminé', 'Byarangiye', 'Kihikire'],
  ['No active plans right now', 'Tewali nteekateeka ekola kati', 'Hakuna mipango inayoendelea sasa', 'Aucun plan actif pour le moment', 'Nta gahunda irakora ubu', 'Tihariho nteekateeka erikukora hati'],
  ['No active plans. Check Completed to see the ones that finished.', 'Tewali nteekateeka ekola. Nyiga Kiwedde okulaba ezo ezaggwa.', 'Hakuna mipango inayoendelea. Gusa Imekamilika kuona iliyokwisha.', 'Aucun plan actif. Ouvrez Terminé pour voir ceux qui sont arrivés à terme.', 'Nta gahunda irakora. Kanda Byarangiye urebe izarangiye.', 'Tihariho nteekateeka erikukora. Kanda Kihikire kureeba ezo ezahwire.'],
  ['Transaction', 'Okukyusa ssente', 'Muamala', '=', 'Igikorwa', 'Okuhingura sente'],
  ['OK', 'Kale', 'Sawa', '=', 'Yego', 'Kale'],
  ['days', 'ennaku', 'siku', 'jours', 'iminsi', 'ebiro'],
  ['Bind Wallet', 'Teeka Ensawo', 'Sajili Pochi', 'Associer le portefeuille', 'Andika umufuka', 'Teeka Ensaho'],
  ['Change Wallet', 'Kyusa Ensawo', 'Badilisha Pochi', 'Changer de portefeuille', 'Hindura umufuka', 'Hindura Ensaho'],
  ['NO WALLET BOUND', 'TEWALI NSAWO ETEEKEDDWA', 'HAKUNA POCHI ILIYOSAJILIWA', 'AUCUN PORTEFEUILLE ASSOCIÉ', 'NTA MUFUKA WANDITSWE', 'TIHARIHO NSAHO ETEIREHO'],
  ['Get the mobile app', 'Funa pulogulaamu ya ssimu', 'Pata programu ya simu', 'Obtenez l\'application mobile', 'Kura porogaramu ya telefone', 'Tunga porogaraamu ya esimu'],
  ['Manage your withdrawal wallet', 'Ddukanya ensawo yo ey\'okuggyamu ssente', 'Dhibiti pochi yako ya kutoa pesa', 'Gérez votre portefeuille de retrait', 'Genzura umufuka wawe wo kubikuza', 'Jwara ensaho yaawe y\'okwihamu sente'],
  ['Transaction history', 'Ebyafaayo by\'ensimbi', 'Historia ya miamala', 'Historique des transactions', 'Amateka y\'ibikorwa', 'Ebyafaayo bya sente'],
  ['Notifications & mail', 'Obubaka n\'ebirango', 'Arifa na barua', 'Notifications et messages', 'Amatangazo n\'ubutumwa', 'Obutumwa n\'ebirango'],
  ['Change login password', 'Kyusa ekisumuluzo ky\'okuyingira', 'Badilisha nenosiri la kuingia', 'Changer le mot de passe de connexion', 'Hindura ijambobanga ryo kwinjira', 'Hindura ekisumuruzo ky\'okutaaha'],
  ['Enter old password', 'Wandiika ekisumuluzo ekikadde', 'Weka nenosiri la zamani', 'Entrez l\'ancien mot de passe', 'Andika ijambobanga rya kera', 'Handiika ekisumuruzo ekikuru'],
  ['Enter new password', 'Wandiika ekisumuluzo ekiggya', 'Weka nenosiri jipya', 'Entrez le nouveau mot de passe', 'Andika ijambobanga rishya', 'Handiika ekisumuruzo ekisya'],
  ['Re-enter new password', 'Ddamu owandiike ekisumuluzo ekiggya', 'Weka tena nenosiri jipya', 'Saisissez à nouveau le nouveau mot de passe', 'Ongera wandike ijambobanga rishya', 'Garuka ohandiike ekisumuruzo ekisya'],
  ['No spins left. Your next free spin unlocks at midnight.', 'Tewali kuzungusa kusigadde. Okuzungusa okw\'obwereere okuddako kujja mu ttumbi.', 'Hakuna mizungusho iliyobaki. Mzungusho wako wa bure unaofuata unafunguka usiku wa manane.', 'Plus de tours disponibles. Votre prochain tour gratuit s\'ouvre à minuit.', 'Nta kuzunguza gusigaye. Ukuzunguza kwawe k\'ubuntu gukurikira gutangira saa sita z\'ijoro.', 'Tihariho kuzengurutsa kusigaire. Okuzengurutsa kwaawe kw\'obusa nikwija aha kiro.'],
  ['1 spin available', 'Okuzungusa 1 kuliwo', 'Mzungusho 1 unapatikana', '1 tour disponible', 'Kuzunguza 1 gurahari', 'Okuzengurutsa 1 kuriho'],
  ['Contact support for help with your account.', 'Tuukirira abayambi ku bikwata ku akawunti yo.', 'Wasiliana na msaada kwa usaidizi wa akaunti yako.', 'Contactez l\'assistance pour toute question sur votre compte.', 'Vugana na serivisi y\'abakiriya ku bibazo bya konti yawe.', 'Hikirira abahwezi ahabw\'akaunti yaawe.'],
  ['Uganda\'s boldest way to grow your money', 'Engeri esinga obuvumu mu Uganda okukuza ssente zo', 'Njia jasiri zaidi Uganda ya kukuza pesa zako', 'La façon la plus audacieuse d\'Ouganda de faire fructifier votre argent', 'Inzira ishize amanga cyane mu Uganda yo kwungura amafaranga yawe', 'Omuringo ogurikukira obumanzi muri Uganda kukuza sente zaawe'],
  ['If nothing happens, the app is already installed — open it from your home screen. On iPhone, use Share then "Add to Home Screen".', 'Bwe watabaawo kantu, pulogulaamu eteekeddwawo dda — gigguleko ku ssemasomero lyo. Ku iPhone, kozesa Share olyoke oyongere "Add to Home Screen".', 'Kama hakuna kinachotokea, programu imesakinishwa tayari — ifungue kutoka skrini yako ya kwanza. Kwenye iPhone, tumia Share kisha "Add to Home Screen".', "Si rien ne se passe, l'application est déjà installée — ouvrez-la depuis votre écran d'accueil. Sur iPhone, utilisez Partager puis « Sur l'écran d'accueil ».", 'Niba nta kibaye, porogaramu yamaze gushyirwaho — ifungure ku rupapuro rwawe rw’ibanze. Kuri iPhone, koresha Share hanyuma "Add to Home Screen".', 'Ku kutaribaho kintu, porogaraamu yaateirweho — gyigyure aha ndabiro yaawe. Aha iPhone, kozesa Share reero “Add to Home Screen”.'],
  // The LETTER is what identifies a payment method, and it is deliberately
  // kept: the admin panel where he configures these still says PAY-A / PAY B,
  // so a member naming one is still unambiguous whichever language he reads.
  // Only the English word around it is translated.
  ['PAY-A', 'SASULA-A', 'LIPA-A', 'PAYER-A', 'ISHYURA-A', 'SHASHURA-A'],
  ['PAY B', 'SASULA B', 'LIPA B', 'PAYER B', 'ISHYURA B', 'SHASHURA B'],
  // ── Popup messages, and the activity ticker's own verbs ──
  // A popup only appears when something goes WRONG, and the coverage
  // sweep walks every screen successfully -- so 58 notify() call sites
  // existed and exactly one had ever been on screen while anything was
  // measuring. Found by extracting the arguments of every call site
  // instead. The ticker verbs had never rendered either: its fixture
  // fed it an empty feed.
  ['Could not load your account', 'Tetusobodde kuzuula akawunti yo', 'Imeshindwa kupakia akaunti yako', 'Impossible de charger votre compte', 'Ntibyashobotse gupakira konti yawe', 'Tikibaasiikire kureeta akaunti yaawe'],
  ['Could not complete registration', 'Tetusobodde kumaliriza kwewandiisa', 'Imeshindwa kukamilisha usajili', 'Impossible de finaliser l\'inscription', 'Ntibyashobotse kurangiza kwiyandikisha', 'Tikibaasiikire kumaliriza okwehandiisa'],
  ['Could not save your wallet.', 'Tetusobodde kutereka nsawo yo.', 'Imeshindwa kuhifadhi pochi yako.', 'Impossible d\'enregistrer votre portefeuille.', 'Ntibyashobotse kubika umufuka wawe.', 'Tikibaasiikire kubiika ensaho yaawe.'],
  ['Could not start deposit', 'Tetusobodde kutandika kuteeka ssente', 'Imeshindwa kuanza kuweka pesa', 'Impossible de démarrer la recharge', 'Ntibyashobotse gutangira kubitsa', 'Tikibaasiikire kutandika kuta sente'],
  ['Could not request withdrawal.', 'Tetusobodde kusaba kuggyamu ssente.', 'Imeshindwa kuomba kutoa pesa.', 'Impossible de demander le retrait.', 'Ntibyashobotse gusaba kubikuza.', 'Tikibaasiikire kushaba okwihamu sente.'],
  ['Could not complete purchase', 'Tetusobodde kumaliriza kugula', 'Imeshindwa kukamilisha ununuzi', 'Impossible de finaliser l\'achat', 'Ntibyashobotse kurangiza kugura', 'Tikibaasiikire kumaliriza okugura'],
  ['Could not check in', 'Tetusobodde kukyalira', 'Imeshindwa kuhudhuria', 'Impossible de pointer', 'Ntibyashobotse kwiyandikisha', 'Tikibaasiikire kwoleka'],
  ['Could not check right now', 'Tetusobodde kukebera kati', 'Imeshindwa kuangalia kwa sasa', 'Vérification impossible pour le moment', 'Ntibyashobotse kugenzura ubu', 'Tikibaasiikire kureeba hati'],
  ['Could not submit this right now', 'Tetusobodde kusindika kino kati', 'Imeshindwa kuwasilisha hili kwa sasa', 'Envoi impossible pour le moment', 'Ntibyashobotse kohereza ibi ubu', 'Tikibaasiikire kutuma eki hati'],
  ['That is not your current login password.', 'Ekyo si kisumuluzo kyo kya kati eky\'okuyingira.', 'Hilo si nenosiri lako la sasa la kuingia.', 'Ce n\'est pas votre mot de passe de connexion actuel.', 'Iryo si ijambobanga ryawe rigezweho ryo kwinjira.', 'Ekyo tikisumuruzo kyaawe kya hati eky\'okutaaha.'],
  ['That key did not open the chest.', 'Ekisumuluzo ekyo tekiggudde ssanduku.', 'Ufunguo huo haukufungua sanduku.', 'Cette clé n\'a pas ouvert le coffre.', 'Urwo rufunguzo ntirwafunguye agasanduku.', 'Ekishumuruzo ekyo tikyigwire esanduuku.'],
  ['The spin could not be completed.', 'Okuzungusa tekusobose kuggwa.', 'Mzungusho haukukamilika.', 'Le tour n\'a pas pu être terminé.', 'Ukuzunguza ntikwashoboye kurangira.', 'Okuzengurutsa tikibaasiikire kuhika.'],
  ['That referral code is invalid. Continuing without it.', 'Koodi y\'okuyita eyo si ntuufu. Tugenda mu maaso nga tetugikozesa.', 'Msimbo huo wa mwaliko si sahihi. Tunaendelea bila huo.', 'Ce code de parrainage est invalide. Nous continuons sans lui.', 'Iyo kode yo gutumira ntiyemewe. Turakomeza tutayikoresheje.', 'Koodi y\'okweta egyo tehikire. Nitugyenda omu maisho tutarikugikozesa.'],
  ['Not confirmed yet. Paste the payment message below and submit it.', 'Tekinnakakasibwa. Teeka obubaka bw\'okusasula wammanga obusindike.', 'Bado haijathibitishwa. Bandika ujumbe wa malipo hapa chini na uwasilishe.', 'Pas encore confirmé. Collez le message de paiement ci-dessous et envoyez-le.', 'Ntibirasuzumwa. Shyiramo ubutumwa bwo kwishyura hasi maze ubwohereze.', 'Tikirahamibwa. Ota obutumwa bw\'okushashura ahansi kandi obutume.'],
  ['Submitted', 'Kisindikiddwa', 'Imewasilishwa', 'Envoyé', 'Byoherejwe', 'Kitumirwe'],
  ['The payment request timed out before it was approved on the phone. Nothing was taken. Start a new recharge to try again.', 'Okusaba okusasula kwaggwaako nga tekukkirizibbwa ku ssimu. Tewali ssente eziggiddwa. Tandika okuteekamu ssente okuppya.', 'Ombi la malipo limeisha muda kabla ya kuidhinishwa kwenye simu. Hakuna pesa iliyochukuliwa. Anza kuweka pesa tena.', "La demande de paiement a expiré avant d'être approuvée sur le téléphone. Rien n'a été prélevé. Lancez une nouvelle recharge.", 'Icyifuzo cyo kwishyura cyarangiye mbere yuko cyemezwa kuri telefone. Nta mafaranga yafashwe. Tangira kubitsa bushya.', 'Okushaba okushashura kukahwa kitakaikirizibwa aha simu. Tihariho sente ezihiirwe. Tandika kuteeramu sente burundi.'],
  ['topped up', 'yateekamu ssente', 'ameweka pesa', 'a rechargé', 'yabitsa', 'yaateeramu sente'],
  ['cashed out', 'yaggyamu ssente', 'ametoa pesa', 'a retiré', 'yabikuje', 'yaayihamu sente'],
  ['just deposited', 'yaakateekamu ssente', 'ameweka pesa hivi punde', 'vient de recharger', 'aherutse kubitsa', 'yaahingwire kuteeramu sente'],
  ['just withdrew', 'yaakaggyamu ssente', 'ametoa pesa hivi punde', 'vient de retirer', 'aherutse kubikuza', 'yaahingwire kwihamu sente'],
  // ---- PersonalCare screens (Luganda, Swahili, French). rw/nyn left blank on purpose. ----
  ['Login', 'Yingira', 'Ingia', 'Connexion', '', ''],
  ['New here? Create Account', 'Oli mupya? Tonda Akawunti', 'Mpya hapa? Fungua Akaunti', 'Nouveau ici ? Créer un compte', '', ''],
  ['Choose country', 'Londa ensi', 'Chagua nchi', 'Choisir le pays', '', ''],
  ['Search country', 'Noonya ensi', 'Tafuta nchi', 'Rechercher un pays', '', ''],
  ['No country found', 'Tewali nsi esangiddwa', 'Hakuna nchi iliyopatikana', 'Aucun pays trouvé', '', ''],
  ['Enter Username Number', 'Wandiika ennamba yo', 'Weka namba yako', 'Entrez votre numéro', '', ''],
  ['Please new password', 'Teekawo ekisumuluzo ekipya', 'Tafadhali weka nenosiri jipya', 'Entrez un nouveau mot de passe', '', ''],
  ['Please new password again', 'Ddamu oteekewo ekisumuluzo ekipya', 'Weka nenosiri jipya tena', 'Entrez à nouveau le nouveau mot de passe', '', ''],
  ['Enter Invitation Code', 'Wandiika Koodi y\'Okuyita', 'Weka Msimbo wa Mwaliko', 'Entrez le code d\'invitation', '', ''],
  ['Create Account', 'Tonda Akawunti', 'Fungua Akaunti', 'Créer un compte', '', ''],
  ['Register', 'Weewandiise', 'Jisajili', 'S\'inscrire', '', ''],
  ['I already have an account', 'Nnina akawunti dda', 'Nina akaunti tayari', 'J\'ai déjà un compte', '', ''],
  ['Bonus', 'Bonasi', 'Bonasi', 'Bonus', '', ''],
  ['Group', 'Ekibinja', 'Kikundi', 'Groupe', '', ''],
  ['Hourly Income', 'Ssente za Buli Ssaawa', 'Mapato ya Kila Saa', 'Revenu horaire', '', ''],
  ['Locking', 'Okuggalira', 'Kufunga', 'Verrouillé', '', ''],
  ['Daily profit', 'Amagoba ga lunaku', 'Faida ya Kila Siku', 'Profit quotidien', '', ''],
  ['Total return', 'Ezizzaawo zonna', 'Jumla ya Mapato', 'Rendement total', '', ''],
  ['Buy now', 'Gula Kati', 'Nunua Sasa', 'Acheter maintenant', '', ''],
  ['Income', 'Ssente Eziyingira', 'Mapato', 'Revenus', '', ''],
  ['Share', 'Gabana', 'Shiriki', 'Partager', '', ''],
  ['My', 'Ange', 'Mimi', 'Moi', '', ''],
  ['Welcome to the PersonalCare App', 'Tukwaniriza ku PersonalCare App', 'Karibu kwenye Programu ya PersonalCare', 'Bienvenue sur l\'application PersonalCare', '', ''],
  ['Daily income, daily withdrawal', 'Ssente buli lunaku, okuggyamu buli lunaku', 'Mapato ya kila siku, kutoa kila siku', 'Revenus quotidiens, retraits quotidiens', '', ''],
  ['Earnings every hour', 'Ssente buli ssaawa', 'Mapato kila saa', 'Gains chaque heure', '', ''],
  ['Official customer service will never proactively ask for your password or screenshots of your deposits; please remain vigilant.', 'Obuyambi obwannannyini tebujja kukusaba kisumuluzo kyo wadde ebifaananyi by\'ebyo by\'oteeka mu ssente; tukusaba obeere mulamu.', 'Huduma rasmi kwa wateja haitakuomba kamwe nenosiri lako wala picha za skrini za amana zako; tafadhali kuwa makini.', 'Le service client officiel ne vous demandera jamais votre mot de passe ni des captures d\'écran de vos dépôts ; restez vigilant.', '', ''],
  ['NO DATA', 'TEWALI BIKOLWA', 'HAKUNA DATA', 'AUCUNE DONNÉE', '', ''],
  ['Team size', 'Obunene bw\'ekibiina', 'Ukubwa wa timu', 'Taille de l\'équipe', '', ''],
  ['Share your referral link on social media platforms like Facebook, TikTok, and WhatsApp groups to earn money from home. Commissions can be withdrawn at any time', 'Gabana link yo ey\'okuyita ku mikutu nga Facebook, TikTok ne bagruppu ba WhatsApp olyoke ofune ssente ng\'oli waka. Ssente z\'okuyita osobola okuzigyamu buli kiseera', 'Shiriki kiungo chako cha mwaliko kwenye mitandao ya kijamii kama Facebook, TikTok na vikundi vya WhatsApp ili upate pesa ukiwa nyumbani. Kamisheni zinaweza kutolewa wakati wowote', 'Partagez votre lien de parrainage sur les réseaux sociaux comme Facebook, TikTok et les groupes WhatsApp pour gagner de l\'argent depuis chez vous. Les commissions peuvent être retirées à tout moment', '', ''],
  ['Total income', 'Ezifuniddwa zonna', 'Jumla ya mapato', 'Revenu total', '', ''],
  ['Personal information', 'Ebikukwatako', 'Taarifa binafsi', 'Informations personnelles', '', ''],
  ['Personal Information', 'Ebikukwatako', 'Taarifa Binafsi', 'Informations personnelles', '', ''],
  ['Income details', 'Ebikwata ku ssente ezifunibwa', 'Maelezo ya mapato', 'Détails des revenus', '', ''],
  ['Deposit details', 'Ebikwata ku ssente ezitekebwa', 'Maelezo ya amana', 'Détails des dépôts', '', ''],
  ['Withdrawal details', 'Ebikwata ku ssente ezggyibwamu', 'Maelezo ya utoaji', 'Détails des retraits', '', ''],
  ['About us', 'Ebitukwatako', 'Kuhusu sisi', 'À propos de nous', '', ''],
  ['ABOUT US', 'EBITUKWATAKO', 'KUHUSU SISI', 'À PROPOS DE NOUS', '', ''],
  ['Sign out', 'Fuluma', 'Toka', 'Se déconnecter', '', ''],
  ['Available：', 'Ebiriwo：', 'Inapatikana：', 'Disponible :', '', ''],
  ['Payment Number', 'Ennamba y\'okusasula', 'Namba ya Malipo', 'Numéro de paiement', '', ''],
  ['The mobile money prompt is sent to this number.', 'Okusaba kwa mobile money kusindikibwa ku nnamba eno.', 'Ombi la mobile money linatumwa kwa namba hii.', 'La demande de paiement mobile money est envoyée à ce numéro.', '', ''],
  ['Please do not disclose your app password to anyone', 'Tobuulira muntu yenna kisumuluzo kyo', 'Tafadhali usimwambie mtu yeyote nenosiri la programu yako', 'Ne communiquez votre mot de passe à personne', '', ''],
  ['Please be sure to complete your deposit within the app; do not transfer funds to anyone who calls you', 'Kakasa nti omaliriza okuteeka ssente mu app; tosindika ssente eri muntu yenna akukubira essimu', 'Hakikisha unakamilisha amana yako ndani ya programu; usitume pesa kwa mtu yeyote anayekupigia simu', 'Assurez-vous d\'effectuer votre dépôt dans l\'application ; ne transférez pas d\'argent à quelqu\'un qui vous appelle', '', ''],
  ['If you encounter any issues during the deposit process, please contact customer service immediately', 'Bw\'osanga ekizibu kyonna ng\'oteeka ssente, tuukirira obuyambi mangu ddala', 'Ukikumbana na tatizo lolote wakati wa kuweka pesa, tafadhali wasiliana na huduma kwa wateja mara moja', 'Si vous rencontrez un problème lors du dépôt, contactez immédiatement le service client', '', ''],
  ['Please enter the Deposit amount', 'Wandiika omuwendo', 'Tafadhali weka kiasi cha amana', 'Veuillez saisir le montant du dépôt', '', ''],
  ['Slide to pay, or press Enter', 'Tambuza okusasula, oba nyiga Enter', 'Telezesha ili ulipe, au bonyeza Enter', 'Glissez pour payer, ou appuyez sur Entrée', '', ''],
  ['Balance：', 'Ssente eziriwo：', 'Salio：', 'Solde :', '', ''],
  ['Withdrawals are processed within 30 minutes to 24 hours; you will receive', 'Okuggyamu kukolebwako mu ddakiika 30 okutuuka ku ssaawa 24; ojja kufuna', 'Utoaji unashughulikiwa ndani ya dakika 30 hadi saa 24; utapokea', 'Les retraits sont traités en 30 minutes à 24 heures ; vous recevrez', '', ''],
  ['Real Name', 'Erinnya lyo ddala', 'Jina Halisi', 'Nom réel', '', ''],
  ['Bind Wallet Card', 'Gatta Kaadi y\'Ensawo', 'Unganisha Kadi ya Pochi', 'Lier la carte du portefeuille', '', ''],
  ['Once the withdrawal is complete, please share a screenshot of the successful transaction on your social media', 'Okuggyamu bwe kuggwa, gabana ekifaananyi kya screen eky\'okuggyamu okugenze obulungi ku mikutu gyo', 'Utoaji ukikamilika, tafadhali shiriki picha ya skrini ya muamala uliofanikiwa kwenye mitandao yako ya kijamii', 'Une fois le retrait terminé, veuillez partager une capture d\'écran de la transaction réussie sur vos réseaux sociaux', '', ''],
  ['Enter Amount', 'Wandiika omuwendo', 'Weka kiasi', 'Entrez le montant', '', ''],
  ['Slide to withdraw, or press Enter', 'Tambuza okuggyamu, oba nyiga Enter', 'Telezesha ili utoe, au bonyeza Enter', 'Glissez pour retirer, ou appuyez sur Entrée', '', ''],
  ['Invite friends to join by sharing investment links, complete cumulative tasks and receive high rewards', 'Yita mikwano okwegatta ng\'ogabana links z\'okusiga ssente, kola emirimu egy\'okugatta ofune empeera ennene', 'Alika marafiki kujiunga kwa kushiriki viungo vya uwekezaji, kamilisha kazi za jumla na upokee zawadi kubwa', 'Invitez vos amis en partageant des liens d\'investissement, accomplissez les tâches cumulatives et recevez de grandes récompenses', '', ''],
  ['Team Bonus', 'Bonasi y\'Ekibiina', 'Bonasi ya Timu', 'Bonus d\'équipe', '', ''],
  ['Complete tasks to earn', 'Kola emirimu ofune', 'Kamilisha kazi ili upate', 'Accomplissez des tâches pour gagner', '', ''],
  ['Bind Wallet Address', 'Gatta Endagiriro y\'Ensawo', 'Unganisha Anwani ya Pochi', 'Lier l\'adresse du portefeuille', '', ''],
  ['Real Name :', 'Erinnya lyo ddala :', 'Jina Halisi :', 'Nom réel :', '', ''],
  ['Enter real name', 'Wandiika erinnya lyo ddala', 'Weka jina halisi', 'Entrez votre nom réel', '', ''],
  ['Select wallet', 'Londa ensawo', 'Chagua pochi', 'Choisir le portefeuille', '', ''],
  ['Enter Wallet Account', 'Wandiika akawunti y\'ensawo', 'Weka akaunti ya pochi', 'Entrez le compte du portefeuille', '', ''],
  ['Balance Details', 'Ebikwata ku Ssente eziriwo', 'Maelezo ya Salio', 'Détails du solde', '', ''],
  ['My Income', 'Ssente Zange', 'Mapato Yangu', 'Mes revenus', '', ''],
  ['Subordinate Income', 'Ssente z\'Abali wansi', 'Mapato ya Walio Chini', 'Revenus des subordonnés', '', ''],
  ['Welcome Bonus', 'Bonasi y\'Okukwaniriza', 'Bonasi ya Kukaribisha', 'Bonus de bienvenue', '', ''],
  ['Deposit Records', 'Ebiwandiiko by\'Okuteeka Ssente', 'Rekodi za Amana', 'Historique des dépôts', '', ''],
  ['Withdrawal Records', 'Ebiwandiiko by\'Okuggyamu Ssente', 'Rekodi za Utoaji', 'Historique des retraits', '', ''],
  ['Success', 'Kiwedde bulungi', 'Imefanikiwa', 'Réussi', '', ''],
  ['Rules', 'Amateeka', 'Sheria', 'Règles', '', ''],
  ['Nothing has been written here yet.', 'Tewali kiwandiikiddwa wano nga.', 'Hakuna kilichoandikwa hapa bado.', 'Rien n\'a encore été écrit ici.', '', ''],
  ['Change Password', 'Kyusa Ekisumuluzo', 'Badilisha Nenosiri', 'Changer le mot de passe', '', ''],
  ['Old Password', 'Ekisumuluzo Ekikadde', 'Nenosiri la Zamani', 'Ancien mot de passe', '', ''],
  ['New Password', 'Ekisumuluzo Ekipya', 'Nenosiri Jipya', 'Nouveau mot de passe', '', ''],
  ['New Password 2', 'Ekisumuluzo Ekipya 2', 'Nenosiri Jipya 2', 'Nouveau mot de passe 2', '', ''],
  ['Please enter your old password', 'Wandiika ekisumuluzo kyo ekikadde', 'Tafadhali weka nenosiri lako la zamani', 'Veuillez saisir votre ancien mot de passe', '', ''],
  ['Spins left', 'Okuzungusa okusigaddewo', 'Mizunguko iliyobaki', 'Tours restants', '', ''],
  ['No spins left', 'Tewali kuzungusa kusigaddewo', 'Hakuna mizunguko iliyobaki', 'Aucun tour restant', '', ''],
  ['Support', 'Obuyambi', 'Msaada', 'Assistance', '', ''],
  ['Prompt', 'Okutegeeza', 'Taarifa', 'Avis', '', ''],
  ['Are you sure you want to purchase this product?', 'Okakasa nti oyagala okugula ekintu kino?', 'Una uhakika unataka kununua bidhaa hii?', 'Voulez-vous vraiment acheter ce produit ?', '', ''],
  ['Copy successful', 'Okukoppa kugenze bulungi', 'Imenakiliwa', 'Copié avec succès', '', ''],
  ['Coming soon, please wait', 'Kijja mangu, tusaba olindeko', 'Inakuja hivi karibuni, tafadhali subiri', 'Bientôt disponible, veuillez patienter', '', ''],
  ['Congratulations', 'Tukusiimye', 'Hongera', 'Félicitations', '', ''],
  ['Could not reach the server. Check your connection and try again.', 'Tetusobodde kutuuka ku server. Kebera omutimbagano ogezeeko nate.', 'Imeshindwa kufikia seva. Angalia muunganisho wako ujaribu tena.', 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.', '', ''],
  ['Deposits are not available right now.', 'Okuteeka ssente tekuliwo kati.', 'Amana hazipatikani kwa sasa.', 'Les dépôts ne sont pas disponibles pour le moment.', '', ''],
  ['Insufficient balance, redirecting to deposit...', 'Ssente tezimala, tukutwala ku kuteeka ssente...', 'Salio halitoshi, inakupeleka kwenye amana...', 'Solde insuffisant, redirection vers le dépôt...', '', ''],
  ['Investment Limit...', 'Ekkomo ly\'okusiga ssente...', 'Kikomo cha uwekezaji...', 'Limite d\'investissement...', '', ''],
  ['Please add a payout wallet before withdrawing.', 'Sooka oteekeko ensawo y\'okufunirako ssente nga tonnaggyamu.', 'Tafadhali ongeza pochi ya malipo kabla ya kutoa pesa.', 'Veuillez ajouter un portefeuille de paiement avant de retirer.', '', ''],
  ['Please choose MTN Mobile Money or Airtel Money', 'Londa MTN Mobile Money oba Airtel Money', 'Tafadhali chagua MTN Mobile Money au Airtel Money', 'Veuillez choisir MTN Mobile Money ou Airtel Money', '', ''],
  ['Please enter a valid phone number', 'Wandiika ennamba y\'essimu entuufu', 'Tafadhali weka namba sahihi ya simu', 'Veuillez saisir un numéro de téléphone valide', '', ''],
  ['Please enter the Payment Number', 'Wandiika Ennamba y\'okusasula', 'Tafadhali weka Namba ya Malipo', 'Veuillez saisir le numéro de paiement', '', ''],
  ['Please enter the Withdraw amount', 'Wandiika omuwendo gw\'okuggyamu', 'Tafadhali weka kiasi cha kutoa', 'Veuillez saisir le montant du retrait', '', ''],
  ['The Lucky Wheel is not available right now.', 'Lucky Wheel tekuliwo kati.', 'Lucky Wheel haipatikani kwa sasa.', 'La Roue de la chance n\'est pas disponible pour le moment.', '', ''],
  ['The group link has not been set yet.', 'Link y\'ekibinja tennateekebwawo.', 'Kiungo cha kikundi bado hakijawekwa.', 'Le lien du groupe n\'a pas encore été défini.', '', ''],
  ['The service link has not been set yet.', 'Link y\'obuyambi tennateekebwawo.', 'Kiungo cha huduma bado hakijawekwa.', 'Le lien du service n\'a pas encore été défini.', '', ''],
  ['The two passwords do not match.', 'Ebisumuluzo bibiri tebikwatagana.', 'Manenosiri mawili hayalingani.', 'Les deux mots de passe ne correspondent pas.', '', ''],
  ['Your real name should be in the format: FirstName LastName', 'Erinnya lyo ddala liteekwa okuba: Erinnya erisooka Erinnya ery\'enkomerero', 'Jina lako halisi linapaswa kuwa katika muundo: JinaLaKwanza JinaLaMwisho', 'Votre nom réel doit être au format : Prénom Nom', '', ''],
  ['Old password must be entered', 'Ekisumuluzo ekikadde kirina okuwandiikibwa', 'Nenosiri la zamani lazima liwekwe', 'L\'ancien mot de passe doit être saisi', '', ''],
  ['Incorrect phone number or password.', 'Ennamba y\'essimu oba ekisumuluzo si bituufu.', 'Namba ya simu au nenosiri si sahihi.', 'Numéro de téléphone ou mot de passe incorrect.', '', ''],
  ['An account with this phone number already exists.', 'Akawunti n\'ennamba y\'essimu eno eriwo dda.', 'Akaunti yenye namba hii ya simu tayari ipo.', 'Un compte avec ce numéro de téléphone existe déjà.', '', ''],
  ['That phone number is not valid for the country you chose.', 'Ennamba y\'essimu eyo si ntuufu eri ensi gy\'olonze.', 'Namba hiyo ya simu si sahihi kwa nchi uliyochagua.', 'Ce numéro de téléphone n\'est pas valide pour le pays choisi.', '', ''],
  ['Too many attempts. Please wait a few minutes and try again.', 'Okugezaako kuyitiridde. Lindako eddakiika ntono ogezeeko nate.', 'Majaribio mengi sana. Tafadhali subiri dakika chache ujaribu tena.', 'Trop de tentatives. Veuillez patienter quelques minutes et réessayer.', '', ''],
  ['Too many requests. Slow down.', 'Okusaba kuyitiridde. Genda mpola.', 'Maombi mengi sana. Punguza kasi.', 'Trop de requêtes. Ralentissez.', '', ''],
  ['Session expired. Log in again.', 'Ebiseera byaggwaako. Ddamu oyingire.', 'Kipindi kimeisha. Ingia tena.', 'Session expirée. Reconnectez-vous.', '', ''],
  ['Session expired. Sign in again.', 'Ebiseera byaggwaako. Ddamu oyingire.', 'Kipindi kimeisha. Ingia tena.', 'Session expirée. Reconnectez-vous.', '', ''],
  ['Please sign in again', 'Ddamu oyingire', 'Tafadhali ingia tena', 'Veuillez vous reconnecter', '', ''],
  ['Your current password is incorrect.', 'Ekisumuluzo kyo ekiriwo si kituufu.', 'Nenosiri lako la sasa si sahihi.', 'Votre mot de passe actuel est incorrect.', '', ''],
  ['Password changed.', 'Ekisumuluzo kikyusiddwa.', 'Nenosiri limebadilishwa.', 'Mot de passe modifié.', '', ''],
  ['That referral code does not exist.', 'Koodi y\'okuyita eyo teriwo.', 'Msimbo huo wa mwaliko haupo.', 'Ce code de parrainage n\'existe pas.', '', ''],
  ['You cannot use your own referral code.', 'Tosobola kukozesa koodi yo ey\'okuyita.', 'Huwezi kutumia msimbo wako mwenyewe wa mwaliko.', 'Vous ne pouvez pas utiliser votre propre code de parrainage.', '', ''],
  ['Withdrawal requested, processing now', 'Okusaba okuggyamu kuweereddwa, kukolebwako kati', 'Ombi la kutoa limewasilishwa, linashughulikiwa sasa', 'Retrait demandé, traitement en cours', '', ''],
  ['Bind a withdrawal account first.', 'Sooka ogatte akawunti y\'okuggyamu.', 'Unganisha akaunti ya kutoa kwanza.', 'Liez d\'abord un compte de retrait.', '', ''],
  ['Invalid amount', 'Omuwendo si mutuufu', 'Kiasi si sahihi', 'Montant invalide', '', ''],
  ['No spins left. Come back after midnight for your free daily spin.', 'Tewali kuzungusa kusigaddewo. Komawo ekiro ekikeesezza olyoke ofune okuzungusa okw\'obwereere okwa buli lunaku.', 'Hakuna mizunguko iliyobaki. Rudi baada ya usiku wa manane kupata mzunguko wako wa bure wa kila siku.', 'Aucun tour restant. Revenez après minuit pour votre tour gratuit quotidien.', '', ''],
  ['You have no spins. Buy a Locking product or invite a friend who buys one to earn a spin.', 'Tolina kuzungusa. Gula ekintu eky\'okuggalira oba yita mukwano gwo agule okufuna okuzungusa.', 'Huna mizunguko. Nunua bidhaa ya Kufunga au mwalike rafiki anayenunua ili upate mzunguko.', 'Vous n\'avez aucun tour. Achetez un produit Verrouillé ou invitez un ami qui en achète un pour gagner un tour.', '', ''],
  ['The spin could not be completed. Please try again.', 'Okuzungusa tekusobose kuggwa. Ddamu ogezeeko.', 'Mzunguko haukukamilika. Tafadhali jaribu tena.', 'Le tour n\'a pas pu être terminé. Veuillez réessayer.', '', ''],
  ['The spin could not be completed. Your balance is unchanged.', 'Okuzungusa tekusobose kuggwa. Ssente zo tezikyuse.', 'Mzunguko haukukamilika. Salio lako halijabadilika.', 'Le tour n\'a pas pu être terminé. Votre solde est inchangé.', '', ''],
  ['This product is not open right now.', 'Ekintu kino tekiguddwawo kati.', 'Bidhaa hii haijafunguliwa kwa sasa.', 'Ce produit n\'est pas ouvert pour le moment.', '', ''],
  ['The product has been sold out', 'Ekintu kino kiweddeko', 'Bidhaa hii imeisha', 'Ce produit est épuisé', '', ''],
  ['Payment initiated. Check your phone.', 'Okusasula kutandise. Kebera essimu yo.', 'Malipo yameanzishwa. Angalia simu yako.', 'Paiement lancé. Vérifiez votre téléphone.', '', ''],
  ['This payment has expired. Please start again from Deposit.', 'Okusasula kuno kuyiseewo. Tandika buto okuva ku Kuteeka Ssente.', 'Malipo haya yameisha muda. Tafadhali anza tena kutoka kwenye Amana.', 'Ce paiement a expiré. Veuillez recommencer depuis Dépôt.', '', ''],
  ['Could not load this right now. Please try again.', 'Tetusobodde kuggulawo kino kati. Ddamu ogezeeko.', 'Imeshindwa kupakia hili kwa sasa. Tafadhali jaribu tena.', 'Impossible de charger pour le moment. Veuillez réessayer.', '', ''],
  ['Could not start the payment. Please try again.', 'Tetusobodde kutandika kusasula. Ddamu ogezeeko.', 'Imeshindwa kuanzisha malipo. Tafadhali jaribu tena.', 'Impossible de lancer le paiement. Veuillez réessayer.', '', ''],
  ['Could not create your account right now. Please try again.', 'Tetusobodde kukola akawunti yo kati. Ddamu ogezeeko.', 'Imeshindwa kuunda akaunti yako kwa sasa. Tafadhali jaribu tena.', 'Impossible de créer votre compte pour le moment. Veuillez réessayer.', '', ''],
  ['Could not sign you in right now. Please try again.', 'Tetusobodde kukuyingiza kati. Ddamu ogezeeko.', 'Imeshindwa kukuingiza kwa sasa. Tafadhali jaribu tena.', 'Impossible de vous connecter pour le moment. Veuillez réessayer.', '', ''],
  ['Account suspended. Contact customer service.', 'Akawunti ewereddwa. Tuukirira obuyambi.', 'Akaunti imesimamishwa. Wasiliana na huduma kwa wateja.', 'Compte suspendu. Contactez le service client.', '', ''],
  ['This bonus is no longer available.', 'Bonasi eno teriwo nate.', 'Bonasi hii haipatikani tena.', 'Ce bonus n\'est plus disponible.', '', ''],
  ['Already claimed', 'Kyamaze okuweebwa', 'Imeshachukuliwa', 'Déjà réclamé', '', ''],
  ['Could not claim that bonus right now', 'Tetusobodde kuwa bonasi eyo kati', 'Imeshindwa kudai bonasi hiyo kwa sasa', 'Impossible de réclamer ce bonus pour le moment', '', ''],
  ['A recharge is already being processed. Please wait a moment.', 'Okuteeka ssente kukolebwako dda. Lindako katono.', 'Amana inashughulikiwa tayari. Tafadhali subiri kidogo.', 'Un dépôt est déjà en cours de traitement. Veuillez patienter un instant.', '', ''],
  ['A withdrawal is already being processed. Please wait a moment.', 'Okuggyamu ssente kukolebwako dda. Lindako katono.', 'Utoaji unashughulikiwa tayari. Tafadhali subiri kidogo.', 'Un retrait est déjà en cours de traitement. Veuillez patienter un instant.', '', ''],
  ['Your withdrawal request is being checked. Check Transaction Statement before submitting again.', 'Okusaba kwo okuggyamu kukeberebwa. Kebera Ebiwandiiko bya Ssente nga tonnaddamu kusindika.', 'Ombi lako la kutoa linakaguliwa. Angalia Taarifa ya Miamala kabla ya kuwasilisha tena.', 'Votre demande de retrait est en cours de vérification. Consultez le relevé des transactions avant de soumettre à nouveau.', '', ''],
  ['Finish signing up before topping up.', 'Sooka omalirize okwewandiisa nga tonnateeka ssente.', 'Kamilisha kujisajili kabla ya kuweka pesa.', 'Terminez votre inscription avant de recharger.', '', ''],
  ['Please finish signing up and verify your phone.', 'Maliriza okwewandiisa okakase essimu yo.', 'Tafadhali kamilisha usajili na uthibitishe simu yako.', 'Veuillez terminer votre inscription et vérifier votre téléphone.', '', ''],
  ['Please update the app and try again.', 'Zza app obuggya ogezeeko nate.', 'Tafadhali sasisha programu ujaribu tena.', 'Veuillez mettre à jour l\'application et réessayer.', '', ''],
  ['Please try again.', 'Ddamu ogezeeko.', 'Tafadhali jaribu tena.', 'Veuillez réessayer.', '', ''],
  ['Something went wrong', 'Waliwo ekitaagenze bulungi', 'Kuna hitilafu imetokea', 'Une erreur est survenue', '', ''],
  ['Uganda', '', 'Uganda', 'Ouganda', '', ''],
  ['Kenya', '', 'Kenya', 'Kenya', '', ''],
  ['Tanzania', '', 'Tanzania', 'Tanzanie', '', ''],
  ['Rwanda', '', 'Rwanda', 'Rwanda', '', ''],
  ['Burundi', '', 'Burundi', 'Burundi', '', ''],
  ['South Sudan', '', 'Sudan Kusini', 'Soudan du Sud', '', ''],
  ['DR Congo', '', 'Jamhuri ya Kidemokrasia ya Kongo', 'RD Congo', '', ''],
  ['Ethiopia', '', 'Ethiopia', 'Éthiopie', '', ''],
  ['Somalia', '', 'Somalia', 'Somalie', '', ''],
  ['Sudan', '', 'Sudan', 'Soudan', '', ''],
  ['Nigeria', '', 'Nigeria', 'Nigéria', '', ''],
  ['Ghana', '', 'Ghana', 'Ghana', '', ''],
  ['Cote d\'Ivoire', '', 'Pwani ya Pembe', 'Côte d\'Ivoire', '', ''],
  ['Senegal', '', 'Senegal', 'Sénégal', '', ''],
  ['Cameroon', '', 'Kamerun', 'Cameroun', '', ''],
  ['Togo', '', 'Togo', 'Togo', '', ''],
  ['Burkina Faso', '', 'Burkina Faso', 'Burkina Faso', '', ''],
  ['Benin', '', 'Benin', 'B\u00e9nin', '', ''],
  ['Angola', '', 'Angola', 'Angola', '', ''],
  ['Zambia', '', 'Zambia', 'Zambie', '', ''],
  ['Zimbabwe', '', 'Zimbabwe', 'Zimbabwe', '', ''],
  ['Malawi', '', 'Malawi', 'Malawi', '', ''],
  ['Mozambique', '', 'Msumbiji', 'Mozambique', '', ''],
  ['Botswana', '', 'Botswana', 'Botswana', '', ''],
  ['Namibia', '', 'Namibia', 'Namibie', '', ''],
  ['South Africa', '', 'Afrika Kusini', 'Afrique du Sud', '', ''],
  ['Egypt', 'Misiri', 'Misri', 'Égypte', '', ''],
  ['Morocco', '', 'Moroko', 'Maroc', '', ''],
  ['Algeria', '', 'Aljeria', 'Algérie', '', ''],
  ['Tunisia', '', 'Tunisia', 'Tunisie', '', ''],
  ['United States / Canada', 'Amerika / Kanada', 'Marekani / Kanada', 'États-Unis / Canada', '', ''],
  ['United Kingdom', 'Bungereza', 'Uingereza', 'Royaume-Uni', '', ''],
  ['Ireland', '', 'Ayalandi', 'Irlande', '', ''],
  ['France', 'Bufalansa', 'Ufaransa', 'France', '', ''],
  ['Germany', 'Budaaki', 'Ujerumani', 'Allemagne', '', ''],
  ['Spain', '', 'Uhispania', 'Espagne', '', ''],
  ['Italy', 'Yitale', 'Italia', 'Italie', '', ''],
  ['Netherlands', '', 'Uholanzi', 'Pays-Bas', '', ''],
  ['Belgium', '', 'Ubelgiji', 'Belgique', '', ''],
  ['Sweden', '', 'Uswidi', 'Suède', '', ''],
  ['Norway', '', 'Norwe', 'Norvège', '', ''],
  ['Denmark', '', 'Denmark', 'Danemark', '', ''],
  ['Switzerland', '', 'Uswisi', 'Suisse', '', ''],
  ['Turkey', 'Buturuki', 'Uturuki', 'Turquie', '', ''],
  ['United Arab Emirates', '', 'Falme za Kiarabu', 'Émirats arabes unis', '', ''],
  ['Saudi Arabia', '', 'Saudi Arabia', 'Arabie saoudite', '', ''],
  ['Qatar', '', 'Qatar', 'Qatar', '', ''],
  ['Kuwait', '', 'Kuwait', 'Koweït', '', ''],
  ['India', 'Buyindi', 'India', 'Inde', '', ''],
  ['Pakistan', '', 'Pakistani', 'Pakistan', '', ''],
  ['Bangladesh', '', 'Bangladesh', 'Bangladesh', '', ''],
  ['China', 'Bushiina', 'China', 'Chine', '', ''],
  ['Japan', 'Japani', 'Japani', 'Japon', '', ''],
  ['South Korea', '', 'Korea Kusini', 'Corée du Sud', '', ''],
  ['Singapore', '', 'Singapore', 'Singapour', '', ''],
  ['Malaysia', '', 'Malesia', 'Malaisie', '', ''],
  ['Indonesia', '', 'Indonesia', 'Indonésie', '', ''],
  ['Philippines', '', 'Ufilipino', 'Philippines', '', ''],
  ['Thailand', '', 'Thailand', 'Thaïlande', '', ''],
  ['Vietnam', '', 'Vietnam', 'Vietnam', '', ''],
  ['Australia', '', 'Australia', 'Australie', '', ''],
  ['New Zealand', '', 'New Zealand', 'Nouvelle-Zélande', '', ''],
  ['Brazil', '', 'Brazil', 'Brésil', '', ''],
  ['Mexico', '', 'Meksiko', 'Mexique', '', ''],
  ['Argentina', '', 'Ajentina', 'Argentine', '', ''],
  ['Colombia', '', 'Kolombia', 'Colombie', '', ''],
  // ---- pass 2: wheel rules, payment screens, ledger labels, sign-in notices ----
  ['How to get spins', 'Engeri y\'okufuna okuzungusa', 'Jinsi ya kupata mizunguko', 'Comment obtenir des tours', '', ''],
  ['Invite', 'Yita', 'Alika', 'Inviter', '', ''],
  ['Tap SPIN. The wheel stops on a prize chosen at random; every section has its own chance, so the big prizes come up less often.', 'Nyiga SPIN. Ekyuma kiyimirira ku kirabo ekirondeddwa awatali kulonda; buli kitundu kirina omukisa gwakyo, ebirabo ebinene biva mu bbanga.', 'Bonyeza SPIN. Gurudumu husimama kwenye zawadi iliyochaguliwa kwa nasibu; kila sehemu ina nafasi yake, kwa hivyo zawadi kubwa hutokea mara chache.', 'Appuyez sur SPIN. La roue s\'arrête sur un prix choisi au hasard ; chaque section a sa propre chance, donc les gros prix sortent moins souvent.', '', ''],
  ['A prize is added to your wallet at once and shows in your records as a Lucky Wheel prize.', 'Ekirabo kigattibwa mu nsawo yo mangu era kirabika mu biwandiiko byo nga ekirabo kya Lucky Wheel.', 'Zawadi huongezwa kwenye pochi yako mara moja na huonekana kwenye rekodi zako kama zawadi ya Lucky Wheel.', 'Un prix est ajouté à votre portefeuille immédiatement et apparaît dans vos relevés comme un prix de la Roue de la chance.', '', ''],
  ['A "Try again" section pays nothing, and the spin is used.', 'Ekitundu "Ddamu ogezeeko" tekisasula kintu, era okuzungusa kuba kukozeseddwa.', 'Sehemu ya "Jaribu tena" haitoi chochote, na mzunguko unatumika.', 'Une section « Réessayer » ne paie rien, et le tour est utilisé.', '', ''],
  ['Spins do not run out of time. The oldest spin is used first.', 'Okuzungusa tekuggwaako budde. Okuzungusa okusinga obukadde kukozesebwa kusooka.', 'Mizunguko haiishi muda. Mzunguko wa zamani zaidi hutumika kwanza.', 'Les tours n\'expirent pas. Le plus ancien est utilisé en premier.', '', ''],
  ['Prizes on the wheel', 'Ebirabo ebiri ku kyuma', 'Zawadi kwenye gurudumu', 'Prix sur la roue', '', ''],
  ['It has been added to your wallet.', 'Kigattiddwa mu nsawo yo.', 'Imeongezwa kwenye pochi yako.', 'Il a été ajouté à votre portefeuille.', '', ''],
  ['No prize this time.', 'Tewali kirabo omulundi guno.', 'Hakuna zawadi safari hii.', 'Pas de prix cette fois.', '', ''],
  ['Try again with your next spin.', 'Ddamu ogezeeko ng\'ozunguza omulundi oguddako.', 'Jaribu tena kwa mzunguko wako unaofuata.', 'Réessayez avec votre prochain tour.', '', ''],
  ['Spinning…', 'Kizunguka…', 'Inazunguka…', 'En rotation…', '', ''],
  ['Claimed', 'Kiweereddwa', 'Imechukuliwa', 'Réclamé', '', ''],
  ['Claim', 'Funa', 'Dai', 'Réclamer', '', ''],
  ['Could not load the bonuses', 'Tetusobodde kuggulawo bonasi', 'Imeshindwa kupakia bonasi', 'Impossible de charger les bonus', '', ''],
  ['Coming soon', 'Kijja mangu', 'Inakuja hivi karibuni', 'Bientôt disponible', '', ''],
  ['Processing payment', 'Okusasula kukolebwako', 'Malipo yanashughulikiwa', 'Paiement en cours', '', ''],
  ['Invested', 'Esigiddwa', 'Imewekezwa', 'Investi', '', ''],
  ['Finished', 'Kiweddeko', 'Imekamilika', 'Terminé', '', ''],
  ['Could not load your products.', 'Tetusobodde kuggulawo ebintu byo.', 'Imeshindwa kupakia bidhaa zako.', 'Impossible de charger vos produits.', '', ''],
  ['No investments yet. Browse Products to get started.', 'Tonnasiga ssente. Laba Ebintu otandike.', 'Bado hujawekeza. Angalia Bidhaa ili uanze.', 'Aucun investissement pour l\'instant. Parcourez les produits pour commencer.', '', ''],
  ['Could not load your team', 'Tetusobodde kuggulawo ekibiina kyo', 'Imeshindwa kupakia timu yako', 'Impossible de charger votre équipe', '', ''],
  ['No members at this level yet', 'Tewali bammemba mu mutendera guno nga', 'Hakuna wanachama katika ngazi hii bado', 'Aucun membre à ce niveau pour l\'instant', '', ''],
  ['Mobile：', 'Essimu：', 'Simu：', 'Mobile :', '', ''],
  ['Deposit：', 'Okuteeka：', 'Amana：', 'Dépôt :', '', ''],
  ['Withdraw：', 'Okuggyamu：', 'Toa：', 'Retrait :', '', ''],
  ['Time :', 'Obudde :', 'Muda :', 'Heure :', '', ''],
  ['Balance :', 'Ssente eziriwo :', 'Salio :', 'Solde :', '', ''],
  ['Balance Record', 'Ebiwandiiko bya Ssente', 'Rekodi ya Salio', 'Historique du solde', '', ''],
  ['Total profit', 'Amagoba gonna', 'Faida jumla', 'Profit total', '', ''],
  ['Product', 'Ekintu', 'Bidhaa', 'Produit', '', ''],
  ['Return', 'Okuddawo', 'Mapato', 'Rendement', '', ''],
  ['Copied.', 'Kikoppeddwa.', 'Imenakiliwa.', 'Copié.', '', ''],
  ['View Benefits', 'Laba Ebirungi', 'Tazama Faida', 'Voir les avantages', '', ''],
  ['Account number', 'Ennamba ya akawunti', 'Namba ya akaunti', 'Numéro de compte', '', ''],
  ['Saving…', 'Kitereka…', 'Inahifadhi…', 'Enregistrement…', '', ''],
  ['Help Me', 'Nnyambe', 'Nisaidie', 'Aidez-moi', '', ''],
  ['Help', 'Obuyambi', 'Msaada', 'Aide', '', ''],
  ['Add withdrawal account', 'Yongerako akawunti y\'okuggyamu', 'Ongeza akaunti ya kutoa', 'Ajouter un compte de retrait', '', ''],
  ['Enter a valid bank account number.', 'Wandiika ennamba ya akawunti ya bbanka entuufu.', 'Weka namba sahihi ya akaunti ya benki.', 'Saisissez un numéro de compte bancaire valide.', '', ''],
  ['Purchase Returned', 'Ssente z\'Okugula Ezizzeemu', 'Ununuzi Umerudishwa', 'Achat remboursé', '', ''],
  ['Referral Commission', 'Kamisoni y\'Okuyita', 'Kamisheni ya Mwaliko', 'Commission de parrainage', '', ''],
  ['Gift Code', 'Koodi y\'Ekirabo', 'Msimbo wa Zawadi', 'Code cadeau', '', ''],
  ['Check-in Reward', 'Empeera y\'Okukyalira', 'Zawadi ya Kuhudhuria', 'Récompense de pointage', '', ''],
  ['Team Reward', 'Empeera y\'Ekibiina', 'Zawadi ya Timu', 'Récompense d\'équipe', '', ''],
  ['Mission Salary', 'Omusaala gw\'Omulimu', 'Mshahara wa Kazi', 'Salaire de mission', '', ''],
  ['Mission Reward', 'Empeera y\'Omulimu', 'Zawadi ya Kazi', 'Récompense de mission', '', ''],
  ['Daily Earnings', 'Ssente za Buli Lunaku', 'Mapato ya Kila Siku', 'Gains quotidiens', '', ''],
  ['Hourly Earnings', 'Ssente za Buli Ssaawa', 'Mapato ya Kila Saa', 'Gains horaires', '', ''],
  ['Refund', 'Ssente Ezizzeemu', 'Marejesho', 'Remboursement', '', ''],
  ['Pending Deposit', 'Okuteeka Ssente Kulindiridde', 'Amana Inasubiri', 'Dépôt en attente', '', ''],
  ['Processing Payment', 'Okusasula Kukolebwako', 'Malipo Yanashughulikiwa', 'Paiement en cours', '', ''],
  ['Withdrawal Failed', 'Okuggyamu Kuremye', 'Utoaji Umeshindwa', 'Retrait échoué', '', ''],
  ['Withdrawal Processing', 'Okuggyamu Kukolebwako', 'Utoaji Unashughulikiwa', 'Retrait en cours', '', ''],
  ['Withdrawal Successful', 'Okuggyamu Kugenze Bulungi', 'Utoaji Umefanikiwa', 'Retrait réussi', '', ''],
  ['Failure', 'Kulemererwa', 'Imeshindwa', 'Échec', '', ''],
  ['Pending Payment', 'Okusasula Kulindiridde', 'Malipo Yanasubiri', 'Paiement en attente', '', ''],
  ['Processing', 'Kukolebwako', 'Inashughulikiwa', 'En cours', '', ''],
  ['Back to Home', 'Ddayo ku Awaka', 'Rudi Nyumbani', 'Retour à l\'accueil', '', ''],
  ['Checking…', 'Kikebera…', 'Inakagua…', 'Vérification…', '', ''],
  ['Request sent to your provider', 'Okusaba kusindikiddwa eri omuwa obuweereza', 'Ombi limetumwa kwa mtoa huduma wako', 'Demande envoyée à votre fournisseur', '', ''],
  ['Approve the prompt on your phone', 'Kakasa okusaba ku ssimu yo', 'Idhinisha ombi kwenye simu yako', 'Approuvez la demande sur votre téléphone', '', ''],
  ['Approve on your phone', 'Kakasa ku ssimu yo', 'Idhinisha kwenye simu yako', 'Approuvez sur votre téléphone', '', ''],
  ['Provider', 'Omuwa obuweereza', 'Mtoa huduma', 'Fournisseur', '', ''],
  ['Reference', 'Ennamba y\'okujuliza', 'Marejeleo', 'Référence', '', ''],
  ['The payment did not go through. Nothing was taken from you.', 'Okusasula tekuyise. Tewali ssente ziggiddwa ku ggwe.', 'Malipo hayakufanikiwa. Hakuna kilichochukuliwa kutoka kwako.', 'Le paiement n\'a pas abouti. Rien n\'a été prélevé.', '', ''],
  ['Could not read the answer. Check Records before trying again.', 'Tetusobodde kusoma kyakuddamu. Kebera Ebiwandiiko nga tonnaddamu.', 'Imeshindwa kusoma jibu. Angalia Rekodi kabla ya kujaribu tena.', 'Impossible de lire la réponse. Consultez l\'historique avant de réessayer.', '', ''],
  ['Still waiting', 'Tukyalindirira', 'Bado tunasubiri', 'Toujours en attente', '', ''],
  ['Submitting…', 'Kisindika…', 'Inawasilisha…', 'Envoi…', '', ''],
  ['Could not complete investment', 'Tetusobodde kumaliriza kusiga ssente', 'Imeshindwa kukamilisha uwekezaji', 'Impossible de finaliser l\'investissement', '', ''],
  ['Try again', 'Ddamu ogezeeko', 'Jaribu tena', 'Réessayer', '', ''],
  ['Payment failed', 'Okusasula kulemye', 'Malipo Yameshindwa', 'Paiement échoué', '', ''],
  ['Deposit received', 'Okuteeka ssente kuweereddwa', 'Amana imepokelewa', 'Dépôt reçu', '', ''],
  ['Your payment was approved and the money has been added to your wallet.', 'Okusasula kwo kukkiriziddwa era ssente zigattiddwa mu nsawo yo.', 'Malipo yako yameidhinishwa na pesa zimeongezwa kwenye pochi yako.', 'Votre paiement a été approuvé et l\'argent a été ajouté à votre portefeuille.', '', ''],
  ['The payment has not been confirmed yet and nothing is lost. If you approve it, your balance updates on its own; you can also look in your records later.', 'Okusasula tekunnakakasibwa era tewali ssente ezifiiridde. Bw\'okukkiriza, ssente zo ziggwa zokka; era osobola n\'okulaba mu biwandiiko byo oluvannyuma.', 'Malipo bado hayajathibitishwa na hakuna kilichopotea. Ukiyaidhinisha, salio lako litasasishwa lenyewe; unaweza pia kuangalia kwenye rekodi zako baadaye.', 'Le paiement n\'est pas encore confirmé et rien n\'est perdu. Si vous l\'approuvez, votre solde se met à jour tout seul ; vous pouvez aussi consulter votre historique plus tard.', '', ''],
  ['Your payment is detected automatically. You can close this screen with the X: once you approve, the money is added to your wallet anyway.', 'Okusasula kwo kuzuulibwa kyokka. Osobola okuggalawo ekifaananyi kino n\'X: bw\'okkiriza, ssente zigattibwa mu nsawo yo kyonna.', 'Malipo yako hutambuliwa kiotomatiki. Unaweza kufunga skrini hii kwa X: ukishaidhinisha, pesa huongezwa kwenye pochi yako vyovyote vile.', 'Votre paiement est détecté automatiquement. Vous pouvez fermer cet écran avec le X : une fois approuvé, l\'argent est de toute façon ajouté à votre portefeuille.', '', ''],
  ['Still waiting for the provider', 'Tukyalindiridde omuwa obuweereza', 'Bado tunasubiri mtoa huduma', 'En attente du fournisseur', '', ''],
  ['The payment has not been confirmed yet, and nothing is lost. If it goes through, your balance updates on its own automatically, or look under Transaction Statement later to check.', 'Okusasula tekunnakakasibwa era tewali ssente ezifiiridde. Bwe kuyita, ssente zo ziggwa zokka, oba laba mu Biwandiiko bya Ssente oluvannyuma.', 'Malipo bado hayajathibitishwa na hakuna kilichopotea. Yakifanikiwa, salio lako litasasishwa lenyewe, au angalia Taarifa ya Miamala baadaye.', 'Le paiement n\'est pas encore confirmé et rien n\'est perdu. S\'il aboutit, votre solde se met à jour automatiquement, ou consultez le relevé des transactions plus tard.', '', ''],
  ['Could not load the sign-in service. Check your connection, then reload the app.', 'Tetusobodde kuggulawo obuweereza bw\'okuyingira. Kebera omutimbagano, ddamu oggulewo app.', 'Imeshindwa kupakia huduma ya kuingia. Angalia muunganisho wako, kisha pakia upya programu.', 'Impossible de charger le service de connexion. Vérifiez votre connexion, puis rechargez l\'application.', '', ''],
  ['Sign-up is not available right now. Check your connection and try again.', 'Okwewandiisa tekuliwo kati. Kebera omutimbagano ogezeeko nate.', 'Usajili haupatikani kwa sasa. Angalia muunganisho wako ujaribu tena.', 'L\'inscription n\'est pas disponible pour le moment. Vérifiez votre connexion et réessayez.', '', ''],
  ['Sign-in is not available right now. Check your connection and try again.', 'Okuyingira tekuliwo kati. Kebera omutimbagano ogezeeko nate.', 'Kuingia hakupatikani kwa sasa. Angalia muunganisho wako ujaribu tena.', 'La connexion n\'est pas disponible pour le moment. Vérifiez votre connexion et réessayez.', '', ''],
  ['Could not open your account. Please try logging in again.', 'Tetusobodde kuggulawo akawunti yo. Gezaako okuyingira nate.', 'Imeshindwa kufungua akaunti yako. Tafadhali jaribu kuingia tena.', 'Impossible d\'ouvrir votre compte. Veuillez réessayer de vous connecter.', '', ''],
  ['Could not verify your login session. Please try again.', 'Tetusobodde kukakasa okuyingira kwo. Ddamu ogezeeko.', 'Imeshindwa kuthibitisha kipindi chako cha kuingia. Tafadhali jaribu tena.', 'Impossible de vérifier votre session. Veuillez réessayer.', '', ''],
  ['No account found for that number.', 'Tewali akawunti esangiddwa ku nnamba eyo.', 'Hakuna akaunti iliyopatikana kwa namba hiyo.', 'Aucun compte trouvé pour ce numéro.', '', ''],
  ['An account with that number already exists.', 'Akawunti ku nnamba eyo eriwo dda.', 'Akaunti yenye namba hiyo tayari ipo.', 'Un compte avec ce numéro existe déjà.', '', ''],
  ['Too many attempts. Try again shortly.', 'Okugezaako kuyitiridde. Ddamu ogezeeko mu kaseera katono.', 'Majaribio mengi sana. Jaribu tena baadaye kidogo.', 'Trop de tentatives. Réessayez dans un instant.', '', ''],
  ['Could not reach the sign-in service. Check your connection and try again.', 'Tetusobodde kutuuka ku buweereza bw\'okuyingira. Kebera omutimbagano ogezeeko nate.', 'Imeshindwa kufikia huduma ya kuingia. Angalia muunganisho wako ujaribu tena.', 'Impossible de joindre le service de connexion. Vérifiez votre connexion et réessayez.', '', ''],
  ['This account has been disabled. Contact support.', 'Akawunti eno ewereddwa. Tuukirira obuyambi.', 'Akaunti hii imezimwa. Wasiliana na msaada.', 'Ce compte a été désactivé. Contactez le support.', '', ''],
  ['Enter a valid mobile number.', 'Wandiika ennamba y\'essimu entuufu.', 'Weka namba sahihi ya simu.', 'Saisissez un numéro de mobile valide.', '', ''],
  ['Sign-in is temporarily unavailable. Please try again shortly.', 'Okuyingira kuwedde okumala akaseera. Ddamu ogezeeko mu kaseera katono.', 'Kuingia hakupatikani kwa muda. Tafadhali jaribu tena baadaye kidogo.', 'La connexion est temporairement indisponible. Veuillez réessayer dans un instant.', '', ''],
  ['Something went wrong. Try again.', 'Waliwo ekitaagenze bulungi. Ddamu ogezeeko.', 'Kuna hitilafu imetokea. Jaribu tena.', 'Une erreur est survenue. Réessayez.', '', ''],
  ['Connecting…', 'Kyegatta…', 'Inaunganisha…', 'Connexion…', '', ''],
  ['Registration successful', 'Okwewandiisa kugenze bulungi', 'Usajili umefanikiwa', 'Inscription réussie', '', ''],
  ['Login successful', 'Oyingidde bulungi', 'Umeingia kwa mafanikio', 'Connexion réussie', '', ''],
  ['Use saved password?', 'Kozesa ekisumuluzo ekyatereka?', 'Tumia nenosiri lililohifadhiwa?', 'Utiliser le mot de passe enregistré ?', '', ''],
  ['Your sign-up was not finished.', 'Okwewandiisa kwo tekuggwa.', 'Usajili wako haukukamilika.', 'Votre inscription n\'a pas été terminée.', '', ''],
  ['Your session ended. Please log in again. If this repeats, check automatic date and time on your phone.', 'Ebiseera byo biwedde. Ddamu oyingire. Bwe kiddamu, kebera ennaku n\'essaawa ku ssimu yo.', 'Kipindi chako kimeisha. Tafadhali ingia tena. Ikirudia, angalia tarehe na saa za kiotomatiki kwenye simu yako.', 'Votre session s\'est terminée. Veuillez vous reconnecter. Si cela se répète, vérifiez la date et l\'heure automatiques de votre téléphone.', '', ''],
  ['Request timed out. Check Transaction Statement before trying a payment again.', 'Okusaba kuyiseewo. Kebera Ebiwandiiko bya Ssente nga tonnaddamu kusasula.', 'Ombi limechukua muda mrefu. Angalia Taarifa ya Miamala kabla ya kujaribu malipo tena.', 'La requête a expiré. Consultez le relevé des transactions avant de réessayer un paiement.', '', ''],
  ['Your login session was rejected. Please log in again. If this continues, contact support.', 'Okuyingira kwo kugaaniddwa. Ddamu oyingire. Bwe kiddamu, tuukirira obuyambi.', 'Kipindi chako cha kuingia kimekataliwa. Tafadhali ingia tena. Ikiendelea, wasiliana na msaada.', 'Votre session a été rejetée. Veuillez vous reconnecter. Si cela continue, contactez le support.', '', ''],
  ["Send exactly:", "Weereza kyennyini:", "Tuma kiasi hiki hasa:", "Envoyez exactement :", '', ''],
  ["The payment is expected to be successful in 2-10 minutes. Click to refresh the results.", "Okusasula kusuubirwa okutuukirira mu ddakiika 2-10.<br>Nyiga okuzza obuggya ebivuddemu.", "Malipo yanatarajiwa kufanikiwa ndani ya dakika 2-10.<br>Bofya ili kusasisha matokeo.", "Le paiement devrait aboutir dans 2 à 10 minutes.<br>Cliquez pour actualiser les résultats.", '', ''],
  ["Get results faster!", "Funa ebivuddemu mangu!", "Pata matokeo haraka!", "Obtenez les résultats plus vite !", '', ''],
  ["Fill in the payment SMS or transaction ID", "Wandiika SMS y'okusasula oba ennamba ya transaction", "Weka SMS ya malipo au kitambulisho cha muamala", "Saisissez le SMS de paiement ou l'identifiant de transaction", '', ''],
  ["Paste the transaction hash (TXID) of your transfer", "Teeka transaction hash (TXID) y'okutambuza kwo", "Bandika hash ya muamala (TXID) ya uhamisho wako", "Collez le hash de transaction (TXID) de votre transfert", '', ''],
  ["Transaction hash (TXID)", "", "Hash ya muamala (TXID)", "Hash de transaction (TXID)", '', ''],
  ["A wrong hash, or a transfer on another network, will result in payment loss.", "Hash enkyamu, oba okutambuza ku nkola endala, kijja kuleetera okufiirwa ssente.", "Hash isiyo sahihi, au uhamisho kwenye mtandao mwingine, utasababisha kupoteza malipo.", "Un hash incorrect, ou un transfert sur un autre réseau, entraînera la perte du paiement.", '', ''],
  ["Filling in the wrong payment SMS/transaction ID will result in payment loss.", "Okuwandiika SMS y'okusasula oba ennamba ya transaction enkyamu kijja kuleetera okufiirwa ssente.", "Kuweka SMS ya malipo/kitambulisho cha muamala kisicho sahihi kutasababisha kupoteza malipo.", "Saisir un mauvais SMS de paiement ou identifiant de transaction entraînera la perte du paiement.", '', ''],
  ["Submitted. Our team is checking your payment. Tap Refresh to see the result.", "Kiweerezeddwa. Ttiimu yaffe ekebera okusasula kwo. Nyiga Ddamu ogezeeko olabe ekivuddemu.", "Imewasilishwa. Timu yetu inakagua malipo yako. Gusa Onyesha upya kuona matokeo.", "Envoyé. Notre équipe vérifie votre paiement. Appuyez sur Actualiser pour voir le résultat.", '', ''],
  ["Submitted. Tap Refresh to see the result.", "Kiweerezeddwa. Nyiga Ddamu ogezeeko olabe ekivuddemu.", "Imewasilishwa. Gusa Onyesha upya kuona matokeo.", "Envoyé. Appuyez sur Actualiser pour voir le résultat.", '', ''],
  ["The transaction has expired", "Okusasula kuweddeko", "Muamala umeisha muda", "La transaction a expiré", '', ''],
  ["Successful replication", "Kikoppeddwa bulungi", "Imenakiliwa kwa mafanikio", "Copié avec succès", '', ''],
  ["Please select a payment method first", "Sooka olonde engeri y'okusasula", "Tafadhali chagua njia ya malipo kwanza", "Veuillez d'abord choisir un mode de paiement", '', ''],
  ["Please enter payment account number", "Wandiika ennamba y'akawunti y'okusasula", "Tafadhali weka namba ya akaunti ya malipo", "Veuillez saisir le numéro du compte de paiement", '', ''],
  ["Could not start the payment", "Tetusobodde kutandika kusasula", "Imeshindwa kuanzisha malipo", "Impossible de lancer le paiement", '', ''],
  ["Payment Not Completed", "Okusasula Tekuggwa", "Malipo Hayajakamilika", "Paiement non effectué", '', ''],
  ["This payment was not completed.", "Okusasula kuno tekwaggwa.", "Malipo haya hayakukamilika.", "Ce paiement n'a pas été effectué.", '', ''],
  ["Your payment was received. Your wallet has been credited.", "Okusasula kwo kufunddwa.<br>Ensawo yo eteekeddwamu ssente.", "Malipo yako yamepokelewa.<br>Pochi yako imeongezwa.", "Votre paiement a été reçu.<br>Votre portefeuille a été crédité.", '', ''],
  ["Payment received. Your wallet has been credited.", "Okusasula kufunddwa. Ensawo yo eteekeddwamu ssente.", "Malipo yamepokelewa. Pochi yako imeongezwa.", "Paiement reçu. Votre portefeuille a été crédité.", '', ''],
  ["Please enter payment SMS", "Wandiika SMS y'okusasula", "Tafadhali weka SMS ya malipo", "Veuillez saisir le SMS de paiement", '', ''],
  ["Please enter the transaction hash (TXID)", "Wandiika transaction hash (TXID)", "Tafadhali weka hash ya muamala (TXID)", "Veuillez saisir le hash de transaction (TXID)", '', ''],
  ["Could not submit. Please try again", "Tekiweereddwa. Ddamu ogezeeko", "Imeshindwa kuwasilisha. Tafadhali jaribu tena", "Envoi impossible. Veuillez réessayer", '', ''],
  ["Could not check the payment right now", "Tetusobodde kukebera kusasula kati", "Imeshindwa kukagua malipo sasa hivi", "Impossible de vérifier le paiement pour le moment", '', ''],
  ["You have an unfinished payment.", "Olina okusasula okutaggwa.", "Una malipo ambayo hayajakamilika.", "Vous avez un paiement en cours.", '', ''],
  ["Continue", "Weeyongereyo", "Endelea", "Continuer", '', ''],
  ["This payment is no longer open. Start a new one.", "Okusasula kuno tekukyaggule. Tandika kupya.", "Malipo haya hayako wazi tena. Anzisha mapya.", "Ce paiement n'est plus ouvert. Commencez-en un nouveau.", '', ''],
  ["This payment method is not available right now.", "Engeri y'okusasula eno teriwo kati.", "Njia hii ya malipo haipatikani kwa sasa.", "Ce mode de paiement n'est pas disponible pour le moment.", '', ''],
  ["Money added to your wallet", "Ssente ziteekeddwa mu nsawo yo", "Pesa imeongezwa kwenye pochi yako", "Argent ajouté à votre portefeuille", '', ''],
  ["Copy the wallet address", "Koppa endagiriro y'ensawo", "Nakili anwani ya pochi", "Copier l'adresse du portefeuille", '', ''],
  ["Copy the account name", "Koppa erinnya ly'akawunti", "Nakili jina la akaunti", "Copier le nom du compte", '', ''],
  ["QR code of the wallet address", "QR code y'endagiriro y'ensawo", "Msimbo wa QR wa anwani ya pochi", "Code QR de l'adresse du portefeuille", '', ''],
  ["How to transfer using （AIRTEL to AIRTEL）", "Engeri y'okutambuza ng'okozesa （AIRTEL okudda ku AIRTEL）", "Jinsi ya kuhamisha kwa （AIRTEL kwenda AIRTEL）", "Comment transférer avec （<b>AIRTEL vers AIRTEL</b>）", '', ''],
  ["How to transfer using （MTN to MTN）", "Engeri y'okutambuza ng'okozesa （MTN okudda ku MTN）", "Jinsi ya kuhamisha kwa （MTN kwenda MTN）", "Comment transférer avec （<b>MTN vers MTN</b>）", '', ''],
  ["1: Dial *185#", "1: Kuba <b>*185#</b>", "1: Piga <b>*185#</b>", "1 : Composez <b>*185#</b>", '', ''],
  ["1: Dial *165#", "1: Kuba <b>*165#</b>", "1: Piga <b>*165#</b>", "1 : Composez <b>*165#</b>", '', ''],
  ["2: Select 1 Send money", "2: Londa <b>1</b> Weereza ssente", "2: Chagua <b>1</b> Tuma pesa", "2 : Choisissez <b>1</b> Envoyer de l'argent", '', ''],
  ["2: Select 1 Send Money", "2: Londa <b>1</b> Weereza ssente", "2: Chagua <b>1</b> Tuma pesa", "2 : Choisissez <b>1</b> Envoyer de l'argent", '', ''],
  ["3: Select 1 Airtel Number", "3: Londa <b>1</b> Ennamba ya Airtel", "3: Chagua <b>1</b> Namba ya Airtel", "3 : Choisissez <b>1</b> Numéro Airtel", '', ''],
  ["3: Select 1 Mobile User", "3: Londa <b>1</b> Omukozesa w'essimu", "3: Chagua <b>1</b> Mtumiaji wa simu", "3 : Choisissez <b>1</b> Utilisateur mobile", '', ''],
  ["5: Enter Reason", "5: Wandiika ensonga", "5: Weka sababu", "5 : Saisissez le motif", '', ''],
  ["6: Enter Reason", "6: Wandiika ensonga", "6: Weka sababu", "6 : Saisissez le motif", '', ''],
  ["7: Enter your PIN code", "7: Wandiika koodi yo eya <b>PIN</b>", "7: Weka msimbo wako wa <b>PIN</b>", "7 : Saisissez votre code <b>PIN</b>", '', ''],
  ["1: Open your wallet or exchange", "1: Ggulawo ensawo yo oba exchange", "1: Fungua pochi yako au exchange", "1 : Ouvrez votre portefeuille ou plateforme d'échange", '', ''],
  ["2: Choose Send or Withdraw and the coin USDT", "2: Londa <b>Weereza</b> oba <b>Aggyayo</b> ne coin <b>USDT</b>", "2: Chagua <b>Tuma</b> au <b>Toa</b> na sarafu <b>USDT</b>", "2 : Choisissez <b>Envoyer</b> ou <b>Retirer</b> et la pièce <b>USDT</b>", '', ''],
  ["5: Send, then copy the transaction hash (TXID) and paste it on this page", "5: Weereza, olwo koppa transaction hash (TXID) ogiteeke ku lupapula luno", "5: Tuma, kisha nakili hash ya muamala (TXID) na ubandike kwenye ukurasa huu", "5 : Envoyez, puis copiez le hash de transaction (TXID) et collez-le sur cette page", '', ''],
  ["1: Open the app you pay with", "1: Ggulawo app gy'osasulirako", "1: Fungua programu unayolipia", "1 : Ouvrez l'application avec laquelle vous payez", '', ''],
  ["2: Choose Send or Pay and enter the number above", "2: Londa <b>Weereza</b> oba <b>Sasula</b> owandiike ennamba eri waggulu", "2: Chagua <b>Tuma</b> au <b>Lipa</b> na uweke namba iliyo juu", "2 : Choisissez <b>Envoyer</b> ou <b>Payer</b> et saisissez le numéro ci-dessus", '', ''],
  ["4: Send, then copy the transaction ID from the message you get", "4: Weereza, olwo koppa ennamba ya transaction okuva mu bubaka bw'ofuna", "4: Tuma, kisha nakili kitambulisho cha muamala kutoka kwenye ujumbe unaopokea", "4 : Envoyez, puis copiez l'identifiant de transaction du message reçu", '', ''],
  ["5: Tap Refresh, then enter the transaction ID here and tap Submit", "5: Nyiga Ddamu ogezeeko, owandiike wano ennamba ya transaction olwo onyige Weereza", "5: Gusa Onyesha upya, kisha weka kitambulisho cha muamala hapa na ugonge Wasilisha", "5 : Appuyez sur Actualiser, saisissez ici l'identifiant de transaction puis appuyez sur Envoyer", '', ''],
  ["Tap Duel is not available right now.", "Tap Duel teriiwo kati.", "Tap Duel haipatikani kwa sasa.", "Tap Duel n'est pas disponible pour le moment.", '', ''],
  ["Finish the duel first", "Sooka omalirize okuvuganya", "Maliza pambano kwanza", "Terminez d'abord le duel", '', ''],
  ["How Tap Duel works", "Engeri Tap Duel gy'akola", "Jinsi Tap Duel inavyofanya kazi", "Comment fonctionne Tap Duel", '', ''],
  ["Pick a stake and how long the round lasts. The stake leaves your wallet as soon as you press Find opponent.", "Londa omuwendo gw'oteeka n'obudde bw'omuzannyo. Ssente z'oteeka zivaako mu nsawo yo amangu ddala ng'onyiga Noonya omuvuganya.", "Chagua dau na muda wa raundi. Dau linatoka kwenye pochi yako mara tu unapobonyeza Tafuta mpinzani.", "Choisissez une mise et la durée de la manche. La mise quitte votre portefeuille dès que vous appuyez sur Trouver un adversaire.", '', ''],
  ["We pair you with a real player who picked the same stake and the same length.", "Tukukwataganya n'omuzannyi ddala eyalonda omuwendo n'obudde bwe bumu.", "Tunakuunganisha na mchezaji halisi aliyechagua dau na muda sawa.", "Nous vous associons à un vrai joueur qui a choisi la même mise et la même durée.", '', ''],
  ["After the 3-2-1 countdown, tap the big circle as fast as you can until the clock stops.", "Oluvannyuma lw'okubala 3-2-1, nyiga enneekulungirivu ennene mangu nga bw'osobola okutuusa essawa lw'eyimirira.", "Baada ya kuhesabu 3-2-1, gonga duara kubwa haraka uwezavyo hadi saa isimame.", "Après le compte à rebours 3-2-1, tapez le grand cercle aussi vite que possible jusqu'à l'arrêt du chrono.", '', ''],
  ["The most taps wins both stakes.", "Asinga okunyiga awangula ssente zombi.", "Anayegonga mara nyingi zaidi anashinda dau zote mbili.", "Celui qui a le plus de taps remporte les deux mises.", '', ''],
  ["Same number of taps is a draw: both stakes go back, with no fee.", "Okunyiga kwe kumu kuba kugalana: ssente zombi zidda, tewali nsimbi z'obuweereza.", "Taps sawa ni sare: dau zote mbili zinarudi, bila ada.", "Le même nombre de taps est un match nul : les deux mises sont rendues, sans frais.", '', ''],
  ["No opponent within 30 seconds: your stake goes back to your wallet.", "Bwe watabaawo muvuganya mu sekondi 30: ssente zo zidda mu nsawo yo.", "Hakuna mpinzani ndani ya sekunde 30: dau lako linarudi kwenye pochi yako.", "Aucun adversaire en 30 secondes : votre mise retourne dans votre portefeuille.", '', ''],
  ["Taps faster than a person can tap are not counted, so auto-tappers do not help.", "Okunyiga okusinga ekyo omuntu ky'asobola tekubalibwa, n'olwekyo ebyuma ebinyiga tebiyamba.", "Taps zinazozidi kasi ya binadamu hazihesabiwi, kwa hivyo vigongaji otomatiki havisaidii.", "Les taps plus rapides que ce qu'une personne peut faire ne comptent pas : les auto-tappeurs ne servent à rien.", '', ''],
  ["Got it", "Ntegedde", "Nimeelewa", "Compris", '', ''],
  ["Tap faster. Take the pot.", "Nyiga mangu. Funa ssente zonna.", "Gonga haraka. Chukua zawadi.", "Tapez plus vite. Prenez la cagnotte.", '', ''],
  ["Face a real player. Most taps wins the money.", "Vuganya n'omuzannyi ddala. Asinga okunyiga afuna ssente.", "Kabiliana na mchezaji halisi. Anayegonga zaidi anashinda pesa.", "Affrontez un vrai joueur. Le plus de taps gagne l'argent.", '', ''],
  ["Be the first in the arena", "Beera asooka mu kisaawe", "Kuwa wa kwanza uwanjani", "Soyez le premier dans l'arène", '', ''],
  ["players in the arena", "abazannyi mu kisaawe", "wachezaji uwanjani", "joueurs dans l'arène", '', ''],
  ["player in the arena", "omuzannyi mu kisaawe", "mchezaji uwanjani", "joueur dans l'arène", '', ''],
  ["Choose your stake", "Londa ssente z'oteeka", "Chagua dau lako", "Choisissez votre mise", '', ''],
  ["Round length", "Obudde bw'omuzannyo", "Muda wa raundi", "Durée de la manche", '', ''],
  ["sec", "sek", "sek", "s", '', ''],
  ["Your stake", "Ssente z'oteeka", "Dau lako", "Votre mise", '', ''],
  ["You win", "Ofuna", "Unashinda", "Vous gagnez", '', ''],
  ["Find opponent", "Noonya omuvuganya", "Tafuta mpinzani", "Trouver un adversaire", '', ''],
  ["Not enough balance - Add funds", "Tolina ssente zimala - Teekamu", "Salio halitoshi - Ongeza pesa", "Solde insuffisant - Ajouter des fonds", '', ''],
  ["Your recent duels", "Okuvuganya kwo okwakaggwa", "Mapambano yako ya hivi karibuni", "Vos derniers duels", '', ''],
  ["No duels yet. Your first one is waiting.", "Tonnaba kuvuganya. Ogwa olubereberye gukulindiridde.", "Hakuna pambano bado. La kwanza linakusubiri.", "Aucun duel pour l'instant. Le premier vous attend.", '', ''],
  ["WIN", "WANGUDDE", "USHINDI", "GAGNÉ", '', ''],
  ["LOSS", "OSULWA", "KUSHINDWA", "PERDU", '', ''],
  ["DRAW", "OKUGALANA", "SARE", "NUL", '', ''],
  ["Finding an opponent", "Tunoonya omuvuganya", "Tunatafuta mpinzani", "Recherche d'un adversaire", '', ''],
  ["Waiting for a player with the same stake.", "Tulindirira omuzannyi alina ssente z'emu.", "Tunasubiri mchezaji mwenye dau sawa.", "En attente d'un joueur avec la même mise.", '', ''],
  ["Stake", "Ssente z'oteeka", "Dau", "Mise", '', ''],
  ["Round", "Omuzannyo", "Raundi", "Manche", '', ''],
  ["s left to find a match", "s ezisigaddewo okufuna omuvuganya", "s zimebaki kupata mpinzani", "s restantes pour trouver un adversaire", '', ''],
  ["Cancel and take my stake back", "Sazaamu ntwale ssente zange", "Ghairi na urudishe dau langu", "Annuler et récupérer ma mise", '', ''],
  ["Search cancelled. Your stake is back.", "Okunoonya kusaziddwamu. Ssente zo zidda.", "Utafutaji umeghairiwa. Dau lako limerudi.", "Recherche annulée. Votre mise est rendue.", '', ''],
  ["No opponent found. Your stake is back in your wallet.", "Tewali muvuganya azuuliddwa. Ssente zo zidda mu nsawo yo.", "Hakuna mpinzani aliyepatikana. Dau lako limerudi kwenye pochi yako.", "Aucun adversaire trouvé. Votre mise est rendue dans votre portefeuille.", '', ''],
  ["That duel ended. Your balance is up to date.", "Okuvuganya okwo kuweddeko. Ssente zo zikyuse.", "Pambano hilo limeisha. Salio lako limesasishwa.", "Ce duel est terminé. Votre solde est à jour.", '', ''],
  ["Stakes were updated", "Ssente z'okuteeka zikyusiddwa", "Dau zimesasishwa", "Les mises ont été mises à jour", '', ''],
  ["The stakes were just updated. Please reopen Tap Duel.", "Ssente z'okuteeka zikyusiddwa. Ddamu oggulewo Tap Duel.", "Dau zimesasishwa. Tafadhali fungua Tap Duel upya.", "Les mises viennent d'être mises à jour. Veuillez rouvrir Tap Duel.", '', ''],
  ["Buy a product first to play Tap Duel.", "Sooka ogule ekintu olyoke ozanye Tap Duel.", "Nunua bidhaa kwanza ili ucheze Tap Duel.", "Achetez d'abord un produit pour jouer à Tap Duel.", '', ''],
  ["You are already in a duel.", "Oli mu kuvuganya dda.", "Tayari uko kwenye pambano.", "Vous êtes déjà dans un duel.", '', ''],
  ["Choose a stake and a length.", "Londa ssente z'oteeka n'obudde.", "Chagua dau na muda.", "Choisissez une mise et une durée.", '', ''],
  ["Could not start the duel", "Tetusobodde kutandika kuvuganya", "Imeshindwa kuanzisha pambano", "Impossible de lancer le duel", '', ''],
  ["Could not start the duel. Please try again.", "Tetusobodde kutandika kuvuganya. Ddamu ogezeeko.", "Imeshindwa kuanzisha pambano. Tafadhali jaribu tena.", "Impossible de lancer le duel. Veuillez réessayer.", '', ''],
  ["Could not cancel", "Tetusobodde kusazaamu", "Imeshindwa kughairi", "Impossible d'annuler", '', ''],
  ["Could not cancel. Please try again.", "Tetusobodde kusazaamu. Ddamu ogezeeko.", "Imeshindwa kughairi. Tafadhali jaribu tena.", "Impossible d'annuler. Veuillez réessayer.", '', ''],
  ["The duel has already started.", "Okuvuganya kutandise dda.", "Pambano limeshaanza.", "Le duel a déjà commencé.", '', ''],
  ["This duel is not open any more.", "Okuvuganya kuno tekukyaggule.", "Pambano hili halipo tena.", "Ce duel n'est plus ouvert.", '', ''],
  ["Could not load Tap Duel", "Tetusobodde kuggulawo Tap Duel", "Imeshindwa kupakia Tap Duel", "Impossible de charger Tap Duel", '', ''],
  ["You", "Ggwe", "Wewe", "Vous", '', ''],
  ["Winner takes", "Awangula atwala", "Mshindi anachukua", "Le gagnant remporte", '', ''],
  ["Match found", "Omuvuganya alabiddwa", "Mpinzani amepatikana", "Adversaire trouvé", '', ''],
  ["Get ready to tap the circle as fast as you can.", "Weetegeke okunyiga enneekulungirivu mangu nga bw'osobola.", "Jiandae kugonga duara haraka uwezavyo.", "Préparez-vous à taper le cercle aussi vite que possible.", '', ''],
  ["TAP!", "NYIGA!", "GONGA!", "TAPEZ !", '', ''],
  ["Tap the circle as fast as you can", "Nyiga enneekulungirivu mangu nga bw'osobola", "Gonga duara haraka uwezavyo", "Tapez le cercle aussi vite que possible", '', ''],
  ["Time!", "Obudde buweddeko!", "Muda umeisha!", "Temps écoulé !", '', ''],
  ["Counting the taps...", "Tubala okunyiga...", "Tunahesabu taps...", "Comptage des taps...", '', ''],
  ["You won!", "Ogwanguye!", "Umeshinda!", "Vous avez gagné !", '', ''],
  ["It's a draw", "Kugalanye", "Ni sare", "Match nul", '', ''],
  ["You lost", "Osuuliddwa", "Umeshindwa", "Vous avez perdu", '', ''],
  ["Your winnings are in your wallet.", "Ssente z'ogwanguye ziri mu nsawo yo.", "Ushindi wako uko kwenye pochi yako.", "Vos gains sont dans votre portefeuille.", '', ''],
  ["Same number of taps. Your stake went back to your wallet.", "Okunyiga kwe kumu. Ssente zo zidda mu nsawo yo.", "Taps sawa. Dau lako limerudi kwenye pochi yako.", "Même nombre de taps. Votre mise est retournée dans votre portefeuille.", '', ''],
  ["So close. Take your revenge.", "Kumpi nnyo. Weesasuze.", "Karibu sana. Lipiza kisasi.", "Si près. Prenez votre revanche.", '', ''],
  ["Wallet balance", "Ssente mu nsawo", "Salio la pochi", "Solde du portefeuille", '', ''],
  ["Play again", "Zannya nate", "Cheza tena", "Rejouer", '', ''],
  ["Back to lobby", "Ddayo mu kisenge", "Rudi lobi", "Retour au salon", '', ''],
  ["Tap Duel stake", "Ssente z'okuteeka mu Tap Duel", "Dau la Tap Duel", "Mise Tap Duel", '', ''],
  ["Tap Duel win", "Okuwangula mu Tap Duel", "Ushindi wa Tap Duel", "Gain Tap Duel", '', ''],
  ["Tap Duel stake returned", "Ssente za Tap Duel ziddiziddwa", "Dau la Tap Duel limerudishwa", "Mise Tap Duel rendue", '', ''],
  ["Fee", "Ssente z'obuweereza", "Ada", "Frais", '', ''],
];
// ── SENTENCES WITH A FIGURE SPLICED INTO THEM ──
// The table above matches a WHOLE string, which by construction can never
// match a sentence built at render time: "Fee: 15%" is a different string for
// every fee, so it would need a row per value. This is the second lookup --
// each row is a TEMPLATE with {0}/{1} where the figure goes, matched against
// the rendered text, and the captured figures are dropped into the
// translation untouched.
//
// Two rules make this safe on a money screen:
//   * only the LITERAL words are translated. Whatever {0} captured is copied
//     across verbatim, so an amount, a date, a percentage or an account id
//     can never be rewritten, reordered or re-formatted by a translation.
//   * a template is only tried when the whole string matches end to end, so
//     a pattern cannot rewrite part of a sentence it does not own.
// Placeholders are NUMBERED, not positional, because a translation is allowed
// to put them in a different order than English does.
var LANG_PATTERNS = [
  // [english template, lg, sw, fr, rw, nyn]
  ['About {0}', 'Ku {0}', 'Kuhusu {0}', 'À propos de {0}', 'Ibyerekeye {0}', 'Ahabwa {0}'],
  ['Get the {0} app', 'Funa pulogulaamu ya {0}', 'Pata programu ya {0}', "Obtenez l'application {0}", 'Kura porogaramu ya {0}', 'Tunga porogaraamu ya {0}'],
  ['Your login password is used to sign in to your {0} account.', "Ekisumuluzo kyo eky'okuyingira kikozesebwa okuyingira mu akawunti yo ya {0}.", 'Nenosiri lako la kuingia hutumika kuingia katika akaunti yako ya {0}.', 'Votre mot de passe de connexion sert à vous connecter à votre compte {0}.', 'Ijambobanga ryawe ryo kwinjira rikoreshwa kwinjira mu konti yawe ya {0}.', "Ekisumuruzo kyaawe ky'okutaaha nikikozesibwa kutaaha omu akaunti yaawe ya {0}."],
  ['{0} lets you invest in a range of products with daily income and a 3-level referral program.', '{0} kikusobozesa okuteeka ssente mu byamaguzi bya ngeri nnyingi n’ssente za buli lunaku n’enteekateeka y’okuyita ey’emitendera 3.', '{0} inakuwezesha kuwekeza katika bidhaa mbalimbali na mapato ya kila siku na mpango wa mialiko wa ngazi 3.', '{0} vous permet d’investir dans une gamme de produits avec un revenu quotidien et un programme de parrainage à 3 niveaux.', '{0} ituma ushobora gushora mu bicuruzwa bitandukanye ufite inyungu za buri munsi na gahunda yo gutumira y’inzego 3.', '{0} nikikureetera okuteeramu sente omu byamaguzi bya miringo mingi n’esente za buri izooba n’enteekateeka y’okweta ey’emirengo 3.'],
  ['Fee: {0}%.', "Ssente z'obuweereza: {0}%.", 'Ada: {0}%.', 'Frais : {0} %.', 'Amafaranga ya serivisi: {0}%.', "Sente z'obuheereza: {0}%."],
  ['Fee: {0}%', "Ssente z'obuweereza: {0}%", 'Ada: {0}%', 'Frais : {0} %', 'Amafaranga ya serivisi: {0}%', "Sente z'obuheereza: {0}%"],
  ['LV{0} = {1}%', 'Omutendera {0} = {1}%', 'Ngazi {0} = {1}%', 'Niveau {0} = {1} %', 'Urwego {0} = {1}%', 'Omurengo {0} = {1}%'],
  ['{0} Members', 'Abantu {0}', 'Wanachama {0}', '{0} membres', 'Abanyamuryango {0}', 'Abantu {0}'],
  ['Joined {0}', 'Yeegatta {0}', 'Alijiunga {0}', 'Inscrit le {0}', 'Yinjiye {0}', 'Yaayegaitaho {0}'],
  ['New Balance: {0}', 'Ssente Empya: {0}', 'Salio Jipya: {0}', 'Nouveau solde : {0}', 'Amafaranga mashya: {0}', 'Sente Ensya: {0}'],
  ['ID: {0}', 'Nnamba: {0}', 'Kitambulisho: {0}', 'Identifiant : {0}', 'Nimero: {0}', 'Enamba: {0}'],
  ['Minimum deposit amount: {0}', 'Ssente ezisembayo obutono okuteeka: {0}', 'Kiasi cha chini cha kuweka: {0}', 'Montant minimum de recharge : {0}', 'Ingano ntoya yo kubitsa: {0}', 'Sente ezirikukira obukye okuta: {0}'],
  ['Check In · {0}', 'Okukyalira · {0}', 'Kuhudhuria · {0}', 'Pointage · {0}', 'Kwiyandikisha · {0}', 'Okwoleka · {0}'],
  ['Check in once every day (resets at midnight) to keep your streak and earn {0} each time.', 'Kyalira omulundi gumu buli lunaku (kuddamu ku ttumbi) okukuuma olukalala lwo n’ofune {0} buli mulundi.', 'Hudhuria mara moja kila siku (inarudia usiku wa manane) ili kuendeleza mfululizo wako na kupata {0} kila mara.', 'Pointez une fois par jour (réinitialisé à minuit) pour conserver votre série et gagner {0} à chaque fois.', 'Iyandikishe rimwe ku munsi (bisubirana saa sita z’ijoro) kugira ngo ukomeze urukurikirane rwawe kandi wunguke {0} igihe cyose.', 'Yoleka omurundi gumwe buri izooba (nikugarukamu aha kiro) kurindira orukurato rwaawe kandi otunge {0} buri murundi.'],
  ['Withdraw time: {0} to {1}.', 'Ebiseera by’okuggyamu ssente: {0} okutuuka {1}.', 'Muda wa kutoa pesa: {0} hadi {1}.', 'Heures de retrait : de {0} à {1}.', 'Igihe cyo kubikuza: {0} kugeza {1}.', 'Obwire bw’okwihamu sente: {0} kuhika {1}.'],
  ['Amounts must be a multiple of {0} — for example {1}.', 'Omuwendo gulina kuba gwa {0} — okugeza {1}.', 'Kiasi kinapaswa kuwa kizidishi cha {0} — kwa mfano {1}.', 'Les montants doivent être un multiple de {0} — par exemple {1}.', 'Ingano igomba kuba umubare ushobora kugabanywa na {0} — urugero {1}.', 'Omuhendo gushemereire kuba gwa {0} — nk’oku {1}.'],
  ['Withdrawal amounts should be between {0} and {1}.', 'Ssente z’okuggyamu zirina kuba wakati wa {0} ne {1}.', 'Kiasi cha kutoa kinapaswa kuwa kati ya {0} na {1}.', 'Les montants de retrait doivent être compris entre {0} et {1}.', 'Ingano yo kubikuza igomba kuba iri hagati ya {0} na {1}.', 'Sente z’okwihamu zishemereire kuba hagati ya {0} na {1}.'],
  ['One cash-out at a time — once it is paid you can request the next. Up to {0} per day.', 'Okuggyamu kumu kkumu — nga kusasuddwa osobola okusaba okuddako. Okutuuka ku {0} olunaku.', 'Kutoa pesa moja kwa wakati — baada ya kulipwa unaweza kuomba kingine. Hadi {0} kwa siku.', 'Un retrait à la fois — une fois payé, vous pouvez demander le suivant. Jusqu’à {0} par jour.', 'Kubikuza rimwe gusa — iyo bimaze kwishyurwa ushobora gusaba ibikurikira. Kugeza kuri {0} ku munsi.', 'Okwihamu rumwe — ku kushashwirwe nobaasa kushaba okundi. Kuhika aha {0} aha izooba.'],
  ['{0} spins available', 'Okuzungusa {0} kuliwo', 'Mizungusho {0} inapatikana', '{0} tours disponibles', 'Kuzunguza {0} gurahari', 'Okuzengurutsa {0} kuriho'],
  ['Phone number must start with 0 and be {0} digits', 'Ennamba ya ssimu erina kutandika ne 0 n’eba ya nnamba {0}', 'Namba ya simu inapaswa kuanza na 0 na kuwa tarakimu {0}', 'Le numéro de téléphone doit commencer par 0 et compter {0} chiffres', 'Nimero ya telefone igomba gutangira na 0 kandi ibe imibare {0}', 'Enamba ya esimu ishemereire kutandika na 0 kandi kuba ya namba {0}'],
  ['Your payment number ({0})', 'Ennamba yo ey’okusasula ({0})', 'Namba yako ya malipo ({0})', 'Votre numéro de paiement ({0})', 'Nimero yawe yo kwishyura ({0})', 'Enamba yaawe y’okushashura ({0})'],
  ['Support hours: {0}', 'Ebiseera by’obuyambi: {0}', 'Saa za msaada: {0}', "Heures d'assistance : {0}", 'Amasaha ya serivisi: {0}', 'Obwire bw’obuhwezi: {0}'],
  // The deposit-status screen's own step 1 (a live amount + phone number in
  // one sentence) -- same "translate the words, copy {0}/{1} verbatim" rule
  // as every other template here. French/Swahili only for now; see the
  // LANG_ROWS comment above this same screen's status titles for why the
  // three Bantu columns are left blank rather than guessed on this one.
  ['A payment request for {0} has been sent to {1}.', 'Okusaba okusasula {0} kusindikiddwa ku {1}.', 'Ombi la malipo la {0} limetumwa kwa {1}.', 'Une demande de paiement de {0} a été envoyée à {1}.', '', ''],
  // Popup messages carrying a figure. Same rule as every template
  // here: only the words translate, and whatever {0} captured -- an
  // amount, a percentage, a time, a product name -- is copied across
  // verbatim.
  ['Check-in successful ✓', 'Okukyalira kugenze bulungi ✓', 'Kuhudhuria kumefanikiwa ✓', 'Pointage réussi ✓', 'Kwiyandikisha byagenze neza ✓', 'Okwoleka kugyenzire gye ✓'],
  ['Registration successful ✓', 'Okwewandiisa kugenze bulungi ✓', 'Usajili umefanikiwa ✓', 'Inscription réussie ✓', 'Kwiyandikisha byagenze neza ✓', 'Okuhandiikwa kwagenze gye ✓'],
  ['Withdraw must be a multiple of {0}. Try {1} or {2}.', 'Okuggyamu kulina kuba kwa {0}. Gezaako {1} oba {2}.', 'Kutoa pesa lazima kiwe kizidishi cha {0}. Jaribu {1} au {2}.', 'Le retrait doit être un multiple de {0}. Essayez {1} ou {2}.', 'Kubikuza bigomba kuba umubare ushobora kugabanywa na {0}. Gerageza {1} cyangwa {2}.', 'Okwihamu kushemereire kuba kwa {0}. Gyezaho {1} nari {2}.'],
  ['Withdraw is open from {0} to {1}. Please come back then.', 'Okuggyamu ssente kuggulwa okuva ku {0} okutuuka {1}. Ddamu okomewo mu budde obwo.', 'Kutoa pesa kunapatikana kuanzia {0} hadi {1}. Tafadhali rudi wakati huo.', 'Le retrait est ouvert de {0} à {1}. Merci de revenir à ce moment-là.', 'Kubikuza bifungura kuva {0} kugeza {1}. Ongera ugaruke icyo gihe.', 'Okwihamu sente nikwigurwa kuruga aha {0} kuhika {1}. Ogaruke omu bwire obu.'],
  ['Withdraw of {0} is processing. You will receive {1} after the {2}% charge.', 'Okuggyamu {0} kukolebwako. Ojja kufuna {1} oluvannyuma lw\'ossente z\'obuweereza eza {2}%.', 'Kutoa {0} kunashughulikiwa. Utapokea {1} baada ya ada ya {2}%.', 'Le retrait de {0} est en cours. Vous recevrez {1} après les frais de {2} %.', 'Kubikuza {0} birimo gutunganywa. Uzabona {1} nyuma y\'amafaranga ya serivisi ya {2}%.', 'Okwihamu {0} nikukorwaho. Noija kutunga {1} bwanyima ya sente z\'obuheereza eza {2}%.'],
  ['{0} is now running. You will find it under My Products.', '{0} kitandise. Ojja kukisanga mu Byamaguzi Byange.', '{0} sasa inaendelea. Utaipata chini ya Bidhaa Zangu.', '{0} est maintenant actif. Vous le trouverez dans Mes produits.', '{0} ubu birakora. Uzabisanga muri Ibicuruzwa Byanjye.', '{0} kitandikire. Noija kukishanga omu Byamaguzi Byangye.'],
  ['Already installed, or your browser doesn\'t support installing {0}.', 'Eteekeddwawo dda, oba browser yo teteeka {0}.', 'Tayari imesakinishwa, au kivinjari chako hakiruhusu kusakinisha {0}.', 'Déjà installée, ou votre navigateur ne permet pas d\'installer {0}.', 'Yamaze gushyirwaho, cyangwa mushakisha wawe ntiyemera gushyiraho {0}.', 'Eteirweho, nari browser yaawe teine bushoboorozi bw\'okuteeraho {0}.'],
  // ---- PersonalCare screens ----
  ['Minimum withdrawal: {0}', 'Okuggyamu okusembayo obutono: {0}', 'Kiwango cha chini cha kutoa: {0}', 'Retrait minimum : {0}', '', ''],
  ['The minimum deposit amount is {0}', 'Ssente ezisembayo obutono ez\'okuteeka ze {0}', 'Kiasi cha chini cha amana ni {0}', 'Le montant minimum du dépôt est de {0}', '', ''],
  ['Slide to pay {0}', 'Tambuza okusasula {0}', 'Telezesha ili ulipe {0}', 'Glissez pour payer {0}', '', ''],
  ['Pay {0}', 'Sasula {0}', 'Lipa {0}', 'Payer {0}', '', ''],
  ['Slide to withdraw {0}', 'Tambuza okuggyamu {0}', 'Telezesha ili utoe {0}', 'Glissez pour retirer {0}', '', ''],
  ['Balance : {0}', 'Ssente eziriwo : {0}', 'Salio : {0}', 'Solde : {0}', '', ''],
  ['Income {0}%', 'Ssente {0}%', 'Mapato {0}%', 'Revenu {0} %', '', ''],
  ['Team LV.{0}', 'Ekibiina LV.{0}', 'Timu LV.{0}', 'Équipe LV.{0}', '', ''],
  ['Withdrawal hours: {0} hours', 'Essaawa z\'okuggyamu: essaawa {0}', 'Saa za kutoa pesa: saa {0}', 'Heures de retrait : {0} heures', '', ''],
  ['Withdrawal time: {0} hours', 'Obudde bw\'okuggyamu: essaawa {0}', 'Muda wa kutoa: saa {0}', 'Heures de retrait : {0} heures', '', ''],
  ['Weekend fee (Saturday and Sunday): {0}%', 'Ebisale bya wiikendi (Lwamukaaga ne Ssande): {0}%', 'Ada ya wikendi (Jumamosi na Jumapili): {0}%', 'Frais du week-end (samedi et dimanche) : {0} %', '', ''],
  ['Taxes and fees: {0}%', 'Omusolo n\'ebisale: {0}%', 'Kodi na ada: {0}%', 'Taxes et frais : {0} %', '', ''],
  ['Recharge time {0} x 24 hours', 'Obudde bw\'okuteekamu {0} x essaawa 24', 'Muda wa kuweka pesa {0} x saa 24', 'Heures de recharge {0} x 24 h', '', ''],
  // ---- pass 2 ----
  ['Day {0} of {1}', 'Olunaku {0} ku {1}', 'Siku ya {0} kati ya {1}', 'Jour {0} sur {1}', '', ''],
  ['Coming soon in {0}', 'Kijja mu {0}', 'Inakuja baada ya {0}', 'Bientôt disponible dans {0}', '', ''],
  ['No {0} link is set yet.', 'Tewali link ya {0} eteekeddwawo.', 'Bado hakuna kiungo cha {0}.', 'Aucun lien {0} n\'est encore défini.', '', ''],
  ['{0}. Buy a Locking product: {1} spin(s) for every one you buy.', '{0}. Gula ekintu eky\'okuggalira: okuzungusa {1} buli ky\'ogula.', '{0}. Nunua bidhaa ya Kufunga: mzunguko/mizunguko {1} kwa kila unachonunua.', '{0}. Achetez un produit Verrouillé : {1} tour(s) pour chaque achat.', '', ''],
  ['{0}. Invite a friend: {1} spin(s) when a friend you invited makes their first purchase.', '{0}. Yita mukwano: okuzungusa {1} mukwano gwo gwe wayise bw\'agula omulundi ogwasooka.', '{0}. Mwalike rafiki: mzunguko/mizunguko {1} rafiki uliyemwalika anaponunua kwa mara ya kwanza.', '{0}. Invitez un ami : {1} tour(s) quand un ami invité fait son premier achat.', '', ''],
  ['A mobile money prompt was sent to {0}. Enter your PIN to approve it.', 'Okusaba kwa mobile money kusindikiddwa ku {0}. Wandiika PIN yo okukkiriza.', 'Ombi la mobile money limetumwa kwa {0}. Weka PIN yako ili uidhinishe.', 'Une demande mobile money a été envoyée au {0}. Saisissez votre code PIN pour approuver.', '', ''],
  ['A mobile money prompt was sent. Enter your PIN to approve it.', 'Okusaba kwa mobile money kusindikiddwa. Wandiika PIN yo okukkiriza.', 'Ombi la mobile money limetumwa. Weka PIN yako ili uidhinishe.', 'Une demande mobile money a été envoyée. Saisissez votre code PIN pour approuver.', '', ''],
  ['If the prompt does not come up, dial {0} on that phone to find and approve the pending payment yourself.', 'Okusaba bwe kutajja, kuba {0} ku ssimu eyo oyinze okulaba n\'okukkiriza okusasula okuli mu lindirira.', 'Ikiwa ombi halionekani, piga {0} kwenye simu hiyo ili ujipatie na kuidhinisha malipo yanayosubiri mwenyewe.', 'Si la demande n\'apparaît pas, composez {0} sur ce téléphone pour trouver et approuver vous-même le paiement en attente.', '', ''],
  ["Copy this {0} address and make payment", "Koppa endagiriro eno eya <b>{0}</b> osasule", "Nakili anwani hii ya <b>{0}</b> na ulipe", "Copiez cette adresse <b>{0}</b> et effectuez le paiement", '', ''],
  ["Copy this {0} account and make payment", "Koppa akawunti eno eya <b>{0}</b> osasule", "Nakili akaunti hii ya <b>{0}</b> na ulipe", "Copiez ce compte <b>{0}</b> et effectuez le paiement", '', ''],
  ["{0} Address:", "Endagiriro ya {0}:", "Anwani ya {0}:", "Adresse {0} :", '', ''],
  ["{0} Account:", "Akawunti ya {0}:", "Akaunti ya {0}:", "Compte {0} :", '', ''],
  ["How to pay with {0}", "Engeri y'okusasula ng'okozesa <b>{0}</b>", "Jinsi ya kulipa kwa <b>{0}</b>", "Comment payer avec <b>{0}</b>", '', ''],
  ["3: Choose the network {0} (not any other network)", "3: Londa omukutu <b>{0}</b> (si mulala)", "3: Chagua mtandao <b>{0}</b> (si mtandao mwingine)", "3 : Choisissez le réseau <b>{0}</b> (aucun autre réseau)", '', ''],
  ["4: Paste the address above and enter {0} USDT", "4: Teeka endagiriro eri waggulu owandiike <b>{0}</b> USDT", "4: Bandika anwani iliyo juu na uweke <b>{0}</b> USDT", "4 : Collez l'adresse ci-dessus et saisissez <b>{0}</b> USDT", '', ''],
  ["4: Enter Airtel Number {0}", "4: Wandiika ennamba ya Airtel <b>{0}</b>", "4: Weka namba ya Airtel <b>{0}</b>", "4 : Saisissez le numéro Airtel <b>{0}</b>", '', ''],
  ["4: Enter number {0}", "4: Wandiika ennamba <b>{0}</b>", "4: Weka namba <b>{0}</b>", "4 : Saisissez le numéro <b>{0}</b>", '', ''],
  ["5: Enter Amount {0}", "5: Wandiika omuwendo <b>{0}</b>", "5: Weka kiasi <b>{0}</b>", "5 : Saisissez le montant <b>{0}</b>", '', ''],
  ["6: Enter Amount {0}", "6: Wandiika omuwendo <b>{0}</b>", "6: Weka kiasi <b>{0}</b>", "6 : Saisissez le montant <b>{0}</b>", '', ''],
  ["3: Enter the amount {0}", "3: Wandiika omuwendo <b>{0}</b>", "3: Weka kiasi <b>{0}</b>", "3 : Saisissez le montant <b>{0}</b>", '', ''],
  ["You pay in USDT on the {0} network. 1 USDT = {1}. The next page gives the wallet address to pay to.", "Osasula mu USDT ku mukutu {0}. 1 USDT = {1}. Olupapula oluddirira lukuwa endagiriro y'ensawo gy'osasulirako.", "Unalipa kwa USDT kwenye mtandao wa {0}. 1 USDT = {1}. Ukurasa unaofuata unatoa anwani ya pochi ya kulipia.", "Vous payez en USDT sur le réseau {0}. 1 USDT = {1}. La page suivante donne l'adresse du portefeuille à payer.", '', ''],
  ["Minimum amount is {0}", "Omuwendo ogusinga obutono gwe {0}", "Kiasi cha chini ni {0}", "Le montant minimum est de {0}", '', ''],
  ["Enter a valid {0} mobile number.", "Wandiika ennamba y'essimu entuufu eya {0}.", "Weka namba sahihi ya simu ya {0}.", "Saisissez un numéro de mobile {0} valide.", '', ''],
  ["The most taps wins both stakes, less {0}% of the loser's stake.", "Asinga okunyiga awangula ssente zombi, ng'ayggyeeko {0}% ku ssente z'oyo eyasuulibwa.", "Anayegonga zaidi anashinda dau zote mbili, ukiondoa {0}% ya dau la mshindwa.", "Le plus de taps remporte les deux mises, moins {0} % de la mise du perdant.", '', ''],
  ["{0} players in the arena", "Abazannyi {0} mu kisaawe", "Wachezaji {0} uwanjani", "{0} joueurs dans l'arène", '', ''],
  ["{0} player in the arena", "Omuzannyi {0} mu kisaawe", "Mchezaji {0} uwanjani", "{0} joueur dans l'arène", '', ''],
  ["Win {0}", "Wangula {0}", "Shinda {0}", "Gagnez {0}", '', ''],
  ["{0} sec", "{0} sek", "{0} sek", "{0} s", '', ''],
  ["You {0} : {1} Player {2}", "Ggwe {0} : {1} Omuzannyi {2}", "Wewe {0} : {1} Mchezaji {2}", "Vous {0} : {1} Joueur {2}", '', ''],
  ["Player {0}", "Omuzannyi {0}", "Mchezaji {0}", "Joueur {0}", '', ''],
  ["Not enough balance. You need {0} to play.", "Tolina ssente zimala. Weetaaga {0} okuzannya.", "Salio halitoshi. Unahitaji {0} ili ucheze.", "Solde insuffisant. Il vous faut {0} pour jouer.", '', ''],
  ["Tap Duel stake: {0}", "Ssente z'okuteeka mu Tap Duel: {0}", "Dau la Tap Duel: {0}", "Mise Tap Duel : {0}", '', ''],
  ["Tap Duel win: {0}", "Okuwangula mu Tap Duel: {0}", "Ushindi wa Tap Duel: {0}", "Gain Tap Duel : {0}", '', ''],
  ["Tap Duel stake returned: {0}", "Ssente za Tap Duel ziddiziddwa: {0}", "Dau la Tap Duel limerudishwa: {0}", "Mise Tap Duel rendue : {0}", '', ''],
  ["Tap Duel stake returned: {0} (draw)", "Ssente za Tap Duel ziddiziddwa: {0} (kugalana)", "Dau la Tap Duel limerudishwa: {0} (sare)", "Mise Tap Duel rendue : {0} (match nul)", '', ''],
  ["Tap Duel stake returned: {0} (no opponent)", "Ssente za Tap Duel ziddiziddwa: {0} (tewali muvuganya)", "Dau la Tap Duel limerudishwa: {0} (hakuna mpinzani)", "Mise Tap Duel rendue : {0} (aucun adversaire)", '', ''],
  ["Tap Duel stake returned: {0} (you left)", "Ssente za Tap Duel ziddiziddwa: {0} (wavaawo)", "Dau la Tap Duel limerudishwa: {0} (uliondoka)", "Mise Tap Duel rendue : {0} (vous êtes parti)", '', ''],
  ["Tap Duel stake returned: {0} (the server restarted)", "Ssente za Tap Duel ziddiziddwa: {0} (server yazzeemu okutandika)", "Dau la Tap Duel limerudishwa: {0} (seva ilianza upya)", "Mise Tap Duel rendue : {0} (le serveur a redémarré)", '', ''],
];
// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - END ====
// ==== I18N ENGINE: SHARED WITH THE ADMIN PANEL - BEGIN ====
// build-admin.js lifts everything between these two markers straight into
// the admin bundle, so the panel runs THIS translator rather than a second
// one written to match it. Nothing in here may reference anything the member
// app owns and the admin does not: it depends only on LANG, LANGS,
// LANG_CODES, LANG_ROWS and LANG_PATTERNS, each of which the HOST defines
// above it. Adding a dependency on something app-specific breaks the admin
// panel at build time, which test-admin-i18n.js is there to catch.
// code -> { english: translated }. Built once; an empty cell is simply not
// stored, so a lookup miss and "deliberately English" are the same thing.
var DICT = (function(){
  const out = {};
  for (let i = 1; i < LANG_CODES.length; i++) out[LANG_CODES[i]] = {};
  for (const row of LANG_ROWS) {
    const en = row[0];
    for (let i = 1; i < LANG_CODES.length; i++) {
      const v = row[i];
      // '=' means "the right word in this language IS the English word", set
      // deliberately (French for "Messages" is "Messages"). It stores NO
      // entry, exactly like a blank, so t() returns the English either way --
      // the difference is only that find-untranslated.py can tell a chosen
      // match apart from a cell nobody has filled in yet, instead of
      // reporting the same four French words as gaps on every single run.
      if (v === '=') continue;
      if (typeof v === 'string' && v && v !== en) out[LANG_CODES[i]][en] = v;
    }
  }
  return out;
})();
function langMeta(code){ return LANGS.find(l => l.code === code) || LANGS[0]; }
// The one translator. Everything else in this block is plumbing around it.
function t(s){
  if (LANG === 'en' || typeof s !== 'string' || !s) return s;
  const d = DICT[LANG];
  if (!d) return s;
  const hit = d[s];
  if (typeof hit === 'string' && hit) return hit;
  // Not a whole-string row. Try the templates -- see LANG_PATTERNS.
  return tPattern(s);
}

// Compiled once. Sorted by how much LITERAL text a template carries, longest
// first, so a specific pattern always wins over a loose one no matter what
// order the table is written in -- ordering a table by hand is exactly the
// kind of thing that rots.
var LANG_PATTERN_RE = LANG_PATTERNS.map(row => {
  const parts = String(row[0]).split(/\{(\d+)\}/);
  let src = '^', order = [], literal = 0;
  for (let i = 0; i < parts.length; i++) {
    if (i % 2) { order.push(Number(parts[i])); src += '([\\s\\S]+?)'; }
    else { literal += parts[i].length; src += parts[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  }
  return { re: new RegExp(src + '$'), order, row, literal };
}).sort((a, b) => b.literal - a.literal);
function tPattern(s){
  const idx = LANG_CODES.indexOf(LANG);
  if (idx < 1) return s;
  for (const p of LANG_PATTERN_RE) {
    const tpl = p.row[idx];
    // '=' means the same here as it does in LANG_ROWS: the right wording in
    // this language IS the English one, chosen deliberately (French for
    // "Transactions ({0})" is "Transactions ({0})"). Skipped, so the English
    // reaches the screen -- without this it would be taken as the template
    // and the sentence would render as a bare "=".
    if (typeof tpl !== 'string' || !tpl || tpl === '=' || tpl === p.row[0]) continue;
    const m = p.re.exec(s);
    if (!m) continue;
    return tpl.replace(/\{(\d+)\}/g, (_, n) => {
      const at = p.order.indexOf(Number(n));
      return at >= 0 ? m[at + 1] : '';
    });
  }
  return s;
}
// ── TRANSLATING WHAT IS ALREADY ON SCREEN ──
// This app draws nearly every screen by assigning a template literal to
// innerHTML, so wrapping each visible string in t() would mean editing
// several hundred sites and would still miss whichever one the next round
// adds. Instead the ORIGINAL English is kept per node and the translation is
// applied to the rendered DOM.
//
// Keeping the original is what makes switching Luganda -> French work: a
// second pass reads the stored English, never the Luganda already on screen,
// so nothing is translated twice and switching back to English restores
// exactly what was rendered.
//
// Only a WHOLE trimmed text node that matches a table row is replaced -- never
// a substring. A member's own data (a name, an amount, a product title)
// therefore cannot be rewritten by accident unless it is character-for-
// character one of the rows above, and anything inside [data-no-i18n] is
// skipped outright.
var _i18nText = new WeakMap();
var _i18nAttr = new WeakMap();
var I18N_ATTRS = ['placeholder', 'aria-label', 'title'];
// The longest text node the translator will look at. It exists so this can
// never be dragged through a wall of member-written content, and 160 is right
// for the member app. THE ADMIN PANEL RAISES IT (see build-admin.js): its long
// strings are the operator documentation the owner asked to have translated
// ("whether instructions, settings, sentences"), it renders no member content
// except the pasted SMS -- which carries data-no-i18n and translate="no" for
// its own reasons -- and a row longer than the cap can never apply however
// carefully it is written.
var I18N_MAX_LEN = (typeof I18N_MAX_LEN_OVERRIDE === 'number' && I18N_MAX_LEN_OVERRIDE > 0)
  ? I18N_MAX_LEN_OVERRIDE : 160;
function i18nTextNode(node){
  // A node inside a block this pass already translated as ONE sentence is not
  // ours to touch: re-translating its pieces would undo the whole point.
  // `closest` is guarded because this runs against DOMs that do not implement
  // all of it, and a throw here would stop the screen being translated.
  try {
    if (node.parentElement && node.parentElement.closest &&
        node.parentElement.closest('[data-i18n-b]')) return;
  } catch(_){}
  let src;
  if (_i18nText.has(node)) src = _i18nText.get(node);
  else { src = node.nodeValue; _i18nText.set(node, src); }
  const raw = String(src == null ? '' : src);
  // WHITESPACE IS NORMALISED BEFORE THE LOOKUP, and `&nbsp;` is why. A
  // paragraph written with "400&nbsp;KB" gives a text node holding U+00A0,
  // which is not the ordinary space in the row -- so a perfectly good
  // translation simply never applied, and nothing at runtime said so. (The
  // sweep DID collapse it, so its report showed an ordinary space and the two
  // looked identical; this file already records the same trap biting French.)
  // Line breaks and indentation inside a paragraph are the same story.
  const key = raw.trim().replace(/\s+/g, ' ');
  if (!key || key.length > I18N_MAX_LEN) return;
  const hit = t(key);
  // Untranslated: leave the node exactly as authored, so nothing is reflowed
  // for no reason. Translated: keep the node's own leading/trailing space --
  // it is what separates this node from its neighbours in a sentence.
  const want = hit === key
    ? raw
    : raw.slice(0, raw.length - raw.replace(/^\s+/, '').length) + hit +
      raw.slice(raw.replace(/\s+$/, '').length);
  if (node.nodeValue !== want) node.nodeValue = want;
}
// ── SENTENCES THAT INLINE MARKUP BROKE INTO PIECES ────────────────────────
//
// `Click <b>"Refresh"</b> to check if it is successful` is THREE text nodes,
// none of which is a sentence, so no row could ever apply to it and the line
// stayed English in every language. The admin panel had 164 more of the same
// shape -- nearly all of its instructions and settings copy, which is exactly
// what the owner meant by "even in admin panel, whether instructions,
// settings, sentences".
//
// So a block whose only element children are inline formatting is translated
// AS ONE SENTENCE, keyed on its flattened text.
//
// What disqualifies a block, and why each rule is load-bearing:
//   * any child that is not inline formatting -- a button, an input, a table
//     row: rewriting those destroys real structure;
//   * any descendant carrying an `id`: an id is the hook app code writes
//     into (`$('manPayTotal').textContent = ...`), so replacing the block
//     would throw that element away and the next write would land nowhere;
//   * data-no-i18n anywhere inside, which is how a screen says "this is
//     content, not copy".
var I18N_INLINE_TAGS = { B: 1, STRONG: 1, I: 1, EM: 1, U: 1, SMALL: 1, CODE: 1, SPAN: 1, BR: 1 };
var _i18nBlock = new WeakMap();
function i18nBlockOk(el){
  if (!el || el.nodeType !== 1 || el.hasAttribute('data-no-i18n')) return false;
  const kids = el.children;
  if (!kids || !kids.length) return false;      // no markup: the text path has it
  // A SENTENCE HAS TEXT OF ITS OWN, outside the emphasis inside it. A box
  // holding only elements is a layout container, not a sentence:
  //     <div><span>Wallet balance</span><span>UGX 128,500</span></div>
  // flattens to "Wallet balanceUGX 128,500", which is not a phrase in any
  // language and carries a member's money in it. Requiring at least one
  // direct non-blank text child separates the two exactly.
  let ownText = false;
  for (let n = el.firstChild; n; n = n.nextSibling)
    if (n.nodeType === 3 && String(n.nodeValue || '').trim()) { ownText = true; break; }
  if (!ownText) return false;
  for (let i = 0; i < kids.length; i++) {
    const c = kids[i];
    if (!I18N_INLINE_TAGS[c.tagName]) return false;
    if (c.id || c.hasAttribute('data-no-i18n')) return false;
    for (let j = 0; j < c.children.length; j++) {
      const g = c.children[j];
      if (!I18N_INLINE_TAGS[g.tagName] || g.id || g.children.length) return false;
    }
  }
  return true;
}
// The translated sentence may carry inline emphasis of its own, so that
// `<code>*</code>` in an instruction survives being translated. Everything is
// escaped first and only the inline tags are allowed back: the table ships
// inside this bundle so this is not guarding against an attacker, it is
// guarding against a typo in one translation injecting structure into a page.
function i18nSetBlockHtml(el, text){
  const box = document.createElement('div');
  box.textContent = text;
  el.innerHTML = box.innerHTML.replace(
    /&lt;(\/?)(b|strong|i|em|u|small|code|br)&gt;/gi, '<$1$2>');
}
function i18nBlock(el){
  if (!i18nBlockOk(el)) return false;
  const rec = _i18nBlock.get(el);
  // Already written in this language and untouched since: nothing to do. The observer hands a block back here after its own write.
  if (rec && rec.lang === LANG && el.innerHTML === rec.written) return true;
  // If app code has rewritten this block since we wrote it, what we remember
  // is stale -- translating the OLD sentence back over the new one would be
  // the wrong sentence in the right language, which no sweep looking for
  // English could ever see.
  const srcHtml = (rec && el.innerHTML === rec.written) ? rec.src : el.innerHTML;
  const box = document.createElement('div');
  box.innerHTML = srcHtml;
  const key = String(box.textContent || '').replace(/\s+/g, ' ').trim();
  if (!key || key.length > I18N_MAX_LEN) return false;
  const hit = t(key);
  // English, or nothing in the table: leave the block exactly as authored --
  // which is what keeps the English copy's own bold and code formatting.
  if (hit === key) {
    // Switching back to English (or to a language with no row for it): put the sentence back as the app wrote it.
    if (rec && el.innerHTML === rec.written) el.innerHTML = rec.src;
    _i18nBlock.delete(el); el.removeAttribute('data-i18n-b'); return false;
  }
  i18nSetBlockHtml(el, hit);
  _i18nBlock.set(el, { src: srcHtml, written: el.innerHTML, lang: LANG });
  // The marker is what stops the per-node pass below pulling this sentence
  // apart again, and it is an attribute the observer does not watch.
  el.setAttribute('data-i18n-b', '1');
  return true;
}
// Per element+attr this remembers BOTH the English it was given and the exact
// string it last wrote. Two things depend on keeping the second:
//
//   * the observer below watches attributes, so this function's own writes
//     come straight back to it. Recognising its own output is what stops that
//     being an infinite loop -- a plain flag cannot do it, because observer
//     records are delivered a microtask later, by which time the flag is
//     already clear.
//   * app code is allowed to REPLACE a placeholder with different English
//     (updateReferralFieldHint swaps "Referral code" for "Referral code
//     (optional)"). Remembering only the first English ever seen would
//     translate the OLD sentence back over the new one, which is worse than
//     not translating at all. A value that is not our own output is taken as
//     a new original.
function i18nElementAttrs(el){
  let store = _i18nAttr.get(el);
  for (const a of I18N_ATTRS) {
    if (!el.hasAttribute(a)) continue;
    const cur = el.getAttribute(a);
    let rec = store && store[a];
    if (!rec || (cur !== rec.out && cur !== rec.en)) {
      rec = { en: cur, out: null };
      if (!store) { store = {}; _i18nAttr.set(el, store); }
      store[a] = rec;
    }
    const key = String(rec.en == null ? '' : rec.en).trim();
    if (!key) continue;
    const hit = t(key);
    const want = hit === key ? rec.en : String(rec.en).replace(key, hit);
    rec.out = want;
    if (cur !== want) el.setAttribute(a, want);
  }
}
function translateTree(root){
  if (!root) return;
  try {
    if (root.nodeType === 3) { i18nTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n){
        const p = n.parentElement;
        if (!p) return NodeFilter.FILTER_REJECT;
        const tag = p.tagName;
        if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA') return NodeFilter.FILTER_REJECT;
        if (p.closest('[data-no-i18n]')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    // BLOCKS FIRST, then the leftover text nodes. The order is load-bearing:
    // the per-node pass mutates text in place, so running it first would
    // leave a half-translated block and the whole-sentence key would no
    // longer match anything.
    //
    // In its OWN try/catch on purpose. This pass touches a wider slice of the
    // DOM API than the per-node one (children, firstChild, innerHTML,
    // setAttribute), and on anything that does not implement all of it the
    // shared catch below would swallow the throw and leave the WHOLE screen
    // untranslated -- a new feature taking the old, working one down with it.
    // Degrading to per-node translation is the right failure here.
    try {
      if (root.nodeType === 1 && i18nBlock(root)) { /* handled whole */ }
      const blocks = root.querySelectorAll ? root.querySelectorAll('p,li,div,span,td,th,label,h1,h2,h3,h4,small') : [];
      for (const el of blocks) { if (!el.closest || !el.closest('[data-no-i18n]')) i18nBlock(el); }
    } catch(_){}
    const jobs = [];
    let n;
    while ((n = walker.nextNode())) jobs.push(n);
    for (const node of jobs) i18nTextNode(node);
    if (root.nodeType === 1 && root.matches && root.matches('[placeholder],[aria-label],[title]')) i18nElementAttrs(root);
    const els = root.querySelectorAll ? root.querySelectorAll('[placeholder],[aria-label],[title]') : [];
    for (const el of els) { if (!el.closest('[data-no-i18n]')) i18nElementAttrs(el); }
  } catch(_){}
}
// Newly rendered HTML is translated as it lands.
//
// childList for new nodes, plus attributeFilter for exactly the three
// attributes that carry words. characterData is still deliberately NOT
// observed -- that IS this function's own text output, and there is no way to
// tell it apart from app code writing the same string, so observing it would
// feed the translator its own result forever. Attributes are different only
// because i18nElementAttrs remembers what it wrote and skips it (see above).
//
// The attribute half was missing, and it was a real gap rather than a
// theoretical one: updateReferralFieldHint() sets #regReferral's placeholder
// AFTER the auth screen has been swept, so the Sign Up form's referral field
// stayed in English in every language. Found by find-untranslated.py reading
// the rendered placeholders -- no static check could see it, because the
// string is in the table and the sweep does handle placeholders; what was
// wrong was only WHEN.
var _i18nObserving = false;
function startI18nObserver(){
  if (_i18nObserving || typeof MutationObserver === 'undefined' || !document.body) return;
  _i18nObserving = true;
  try {
    new MutationObserver(muts => {
      if (LANG === 'en') return; // the overwhelmingly common case, one branch
      for (const m of muts) {
        if (m.type === 'attributes') {
          if (m.target && m.target.nodeType === 1 && !m.target.closest('[data-no-i18n]'))
            i18nElementAttrs(m.target);
          continue;
        }
        // A sentence with bold inside it that app code writes with innerHTML arrives as its FRAGMENTS (text, <b>, text), so the
        // block must be offered the whole sentence first, from the element that was written to.
        if (m.addedNodes.length && m.target && m.target.nodeType === 1 && !m.target.closest('[data-no-i18n]')) {
          let whole = false; try { whole = i18nBlock(m.target); } catch(_){}
          if (whole) continue;
        }
        for (const node of m.addedNodes) translateTree(node);
      }
    }).observe(document.body, {
      childList: true, subtree: true,
      attributes: true, attributeFilter: I18N_ATTRS,
    });
  } catch(_){ _i18nObserving = false; }
}
// Exposed for the coverage sweeps, deliberately. find-untranslated.py and
// find-admin-untranslated.py have to know which blocks the engine treats as
// ONE sentence, so they report the flattened sentence as the missing key
// rather than its three fragments. A Python copy of the rule would be a
// second source of truth that drifts, and the row it made you write would be
// keyed on a sentence the engine never forms. This is a pure predicate plus a
// key builder -- it reads the DOM and changes nothing.
try {
  window.__i18nBlockOk = i18nBlockOk;
  window.__i18nMaxLen = function(){ return I18N_MAX_LEN; };
} catch(_){}
// ==== I18N ENGINE: SHARED WITH THE ADMIN PANEL - END ====
// A full pass over the document. Run when the language changes -- including
// changing back TO English, where t() returns each stored original and this
// restores the page word for word.
// The loading screen used to show a translated "Loading..." word (with its
// own localStorage-cached, pre-core-painted translation fix, since the
// screen is on-screen precisely while the core is still inflating and
// there is no translator yet to ask). Removed along with the rest of that
// PersonalCare-specific loader treatment -- the replacement loader shows a plain
// numeric percentage only, which needs no translation at all.
function applyLanguage(){
  try {
    translateTree(document.body);
    const btn = $('langBtnLabel');
    if (btn) btn.textContent = langMeta(LANG).native;
    document.documentElement.setAttribute('lang', LANG);
    paintLangButton();
  } catch(_){}
}
function setLang(code, opts){
  const c = String(code || '').trim().toLowerCase();
  if (!LANG_CODES.includes(c)) return;
  if (c !== LANG) {
    LANG = c;
    try { localStorage.setItem(LANG_STORE_KEY, c); } catch(_){}
  }
  applyLanguage();
  if (!opts || !opts.silent) closeLangPicker();
}
// Which language this device should open in: the one chosen here before, if
// the country still allows it, else the country's own default, else English.
//
// The allowed-list check is not decoration. A country's languages can be
// changed from the panel, and a member left holding a language it no longer
// offers would be reading a UI his own country has withdrawn -- with no way
// to get back to one it does offer, because the button would not list the
// language he is currently in.
function resolveLang(){
  let stored = '';
  try { stored = String(localStorage.getItem(LANG_STORE_KEY) || '').toLowerCase(); } catch(_){}
  const allowed = LANG_ALLOWED.length ? LANG_ALLOWED : ['en'];
  if (stored && allowed.includes(stored) && LANG_CODES.includes(stored)) return stored;
  const def = String(REGION && REGION.defaultLang || '').toLowerCase();
  if (def && allowed.includes(def) && LANG_CODES.includes(def)) return def;
  return allowed[0] || 'en';
}
function applyRegionLanguages(){
  const list = (REGION && Array.isArray(REGION.languages) ? REGION.languages : [])
    .map(c => String(c || '').toLowerCase()).filter(c => LANG_CODES.includes(c));
  LANG_ALLOWED = list.length ? list.filter((c, i) => list.indexOf(c) === i) : ['en'];
  const want = resolveLang();
  if (want !== LANG) setLang(want, { silent: true });
  else { paintLangButton(); applyLanguage(); }
}
// ── THE BUTTON, AND THE PICKER ──
// Hidden while the country allows exactly one language: one option is not a
// choice, and a single-language country should gain no furniture. Same rule
// the admin panel's country switch follows.
function paintLangButton(){
  try {
    const many = LANG_ALLOWED.length > 1;
    for (const id of ['langBtn', 'langRow']) {
      const el = $(id);
      if (el) el.style.display = many ? '' : 'none';
    }
    const lbl = $('langBtnLabel');
    if (lbl) lbl.textContent = langMeta(LANG).native;
    const row = $('langRowValue');
    if (row) row.textContent = langMeta(LANG).native;
  } catch(_){}
}
function closeLangPicker(){
  const bg = $('langSheetBg');
  if (bg) bg.classList.remove('show');
}
// Thousands commas and the decimal point are written here, never left to the phone's own locale (an older phone browser without full
// language data prints 970130.00 or 970 130,00 for the same number). cents=true always shows two decimals.
function numGroup(n, cents){
  let v = Number(n); if (!Number.isFinite(v)) v = 0;
  const neg = v < 0; v = Math.abs(v);
  // A member of another country sees whole numbers only (the server already rounded every amount), never .00
  const fixed = cents && !(typeof STATE !== 'undefined' && STATE && STATE.fx) ? (Math.round(v * 100) / 100).toFixed(2) : String(Math.round(v));
  const parts = fixed.split('.');
  return (neg ? '-' : '') + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (parts[1] ? '.' + parts[1] : '');
}
// The Account tiles show cents when there are some (gift-code rewards can carry them), exactly like Deposit, Withdraw and Records, instead of rounding up.
function ckTile(n){ const v = Number(n) || 0; return numGroup(v, Math.round(v * 100) % 100 !== 0); }
function fmtUGX(n){
  const v = Number(n)||0;
  const hasCents = Math.round(v*100)%100 !== 0;
  return cur() + ' ' + numGroup(v, hasCents);
}
// Keep investment and payout amounts on the same cents-aware formatter.
function fmtUGXCents(n){ return fmtUGX(n); }
// subagent-audit-caught: the deposit/withdraw amount fields have no
// oninput sanitizer, and every amount the app itself shows (quick-amount
// chips, "min UGX 30,000" hints) is comma-formatted via fmtUGX() -- so a
// member typing "30,000" out of habit fed straight into a bare parseInt()
// stops at the comma (parseInt("30,000",10) === 30), producing a
// nonsensical "Minimum amount is UGX 30,000" rejection right next to an
// input that visibly still reads "30,000". Strips thousands separators
// before parsing.
// Whole numbers only: "20000.5" or "2e4" used to be read as 20000 and 2 (parseInt stops at the first non-digit); now they are not numbers.
function parseMoneyInput(v){ const s = String(v||'').replace(/[,\s]/g,''); return /^\d+$/.test(s) ? parseInt(s, 10) : NaN; }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

// ── PersonalCare v2 design helpers ──
// Money the way the screens print it: currency glued to the figure, no
// spaces. vMoney drops the decimals ("UGX11,000"), vMoney2 always shows them
// ("UGX2,200.00"), which is how balances and totals read.
function vMoney(n){
  const v = Number(n) || 0;
  const hasCents = Math.round(v * 100) % 100 !== 0;
  return cur() + numGroup(v, hasCents);
}
// Long money figures (nine digits and more) step the font down in two sizes so they stay on one line inside their box.
function vFit(text, a, b){ var n = String(text).length; return n > b ? 'v-fit2' : n > a ? 'v-fit1' : ''; }
function vMoney2(n){ return cur() + numGroup(n, true); }
// Icons traced from the owner's screenshots live in a square box 288 units wide drawn 1:1 with a 22 px picture (13.1 units = 1 px); the stroke sits on the <g> so a bigger/smaller box keeps the same proportions.
function vSvgT(cx, cy, sw, body, size){ size = size || 288; var h = size / 2; return '<svg viewBox="' + (cx - h) + ' ' + (cy - h) + ' ' + size + ' ' + size + '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke-width="' + sw + '">' + body + '</g></svg>'; }
function vSvg(body, extra){ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '>' + body + '</svg>'; }
var VI = {
  bottle: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/>'),
  bottleDown: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><path d="M191 168V238M173 222L191 242L209 222"/></g>'),
  bottleUp: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><path d="M191 238V158M173 176L191 156L209 176"/></g>'),
  bottleRing: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><circle cx="191" cy="212" r="22" stroke-width="13"/></g>'),
  bottleWallet: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><rect x="163" y="168" width="56" height="44" rx="9"/><path d="M178 168Q191 142 204 168"/></g>'),
  bottleChat: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><ellipse cx="191" cy="168" rx="19" ry="32"/></g>'),
  bottleLock: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><rect x="169" y="172" width="44" height="40" rx="7"/><path d="M178 172V160Q191 136 204 160V172"/></g>'),
  bottleKey: vSvgT(191, 180, 18, '<path d="M170 80Q170 68 181 68H201Q212 68 212 80V99H170Z"/><path d="M180 83H202" stroke-width="6"/><path d="M173 99C150 122 139 148 141 172C143 194 160 202 164 212"/><path d="M209 99C232 122 243 148 241 172C239 194 222 202 218 212"/><circle cx="191" cy="247" r="52"/><path d="M162 242H220M166 254H216" stroke-width="7" stroke-opacity=".6"/><g stroke-width="12"><circle cx="178" cy="164" r="15"/><path d="M189 175L214 206M203 192L212 184"/></g>'),
  cell: vSvgT(590, 215, 11, '<rect x="546" y="108" width="88" height="214" rx="9"/><path d="M548 128H632M548 166H632M548 205H632M548 244H632" stroke-opacity=".6"/>'),
  people: vSvgT(990, 205, 17, '<circle cx="953" cy="143" r="50"/><path d="M1040 95A55 55 0 0 1 1045 190"/><path d="M866 318V292C866 256 895 238 950 238C1005 238 1032 256 1032 292V318"/><path d="M1070 246C1100 252 1112 272 1112 300V318"/>'),
  person: vSvgT(1388, 206, 11, '<circle cx="1388" cy="145" r="54"/><path d="M1296 322V292C1296 262 1325 246 1388 246C1451 246 1480 262 1480 292V322"/>'),
  headset: vSvgT(1467, 228, 22, '<path d="M1332 268C1332 150 1390 90 1467 90C1545 90 1603 150 1603 268"/><path d="M1332 258H1385Q1418 258 1418 288V335Q1418 366 1385 366H1355Q1332 366 1332 335Z"/><path d="M1603 258H1550Q1518 258 1518 288V335Q1518 366 1550 366H1580Q1603 366 1603 335Z"/>', 336),
  megaphone: vSvgT(192, 166, 17, '<path d="M110 100H148V182H110Q92 182 92 164V118Q92 100 110 100Z"/><path d="M148 100L270 62Q296 56 296 82V200Q296 222 272 212L148 178"/><path d="M135 186Q140 215 160 250Q172 272 188 262Q198 252 190 232L178 196"/>'),
  plane: vSvg('<path d="M21 3 3 10.2l7.2 2.8 2.8 7.2z"/><path d="M21 3 10.2 13"/>'),
  gift: vSvg('<rect x="3.5" y="9" width="17" height="11.5" rx="2"/><path d="M2.5 9h19v-3.2h-19z"/><path d="M12 5.8v14.7"/><path d="M12 5.8C10.2 5.8 8.4 5 8.4 3.6 8.4 2.5 9.4 2 10.4 2.4c1.1.5 1.6 1.9 1.6 3.4zM12 5.8c1.8 0 3.6-.8 3.6-2.2 0-1.1-1-1.6-2-1.2-1.1.5-1.6 1.9-1.6 3.4z"/>'),
  tick: vSvg('<path d="m5 12.6 4.3 4.3L19 7.2"/>'),
  chev: vSvg('<path d="m9 5.5 6.5 6.5L9 18.5"/>'),
  trophy: vSvg('<path d="M8 4h8v5.2a4 4 0 0 1-8 0z"/><path d="M8 6.2H4.6a3.2 3.2 0 0 0 3.7 4M16 6.2h3.4a3.2 3.2 0 0 1-3.7 4"/><path d="M12 13.2V17M8.6 20h6.8M10 17h4"/>'),
  clipboard: vSvg('<rect x="5" y="4.5" width="14" height="16.5" rx="2.6"/><path d="M9 4.5V3.3h6v1.2"/><path d="M9 10h.01M12 10h3M9 14h.01M12 14h3M9 18h.01M12 18h3"/>'),
  copy: vSvg('<rect x="9" y="9" width="11" height="11" rx="2.4"/><path d="M15 9V6.4A2.4 2.4 0 0 0 12.6 4H6.4A2.4 2.4 0 0 0 4 6.4v6.2A2.4 2.4 0 0 0 6.4 15H9"/>'),
  errCircle: vSvg('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'),
  key: vSvg('<circle cx="8" cy="15" r="4"/><path d="m11 12 8.5-8.5M16.5 6.5l2.5 2.5M14 9l2 2"/>'),
  okCircle: vSvg('<circle cx="12" cy="12" r="9"/><path d="m8 12.4 2.9 2.9 5.2-5.6"/>'),
  back: vSvg('<path d="m15 5-7 7 7 7"/>', ' stroke-width="2.4"'),
  x: vSvg('<path d="M6 6l12 12M18 6 6 18"/>', ' stroke-width="2.2"'),
  eye: vSvg('<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: vSvg('<path d="M3 3l18 18"/><path d="M10.6 5.7A9.7 9.7 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.3 7.3A16 16 0 0 0 2.5 12S6 18.5 12 18.5a9.6 9.6 0 0 0 4-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
};


var NUMBER_FONT_STACKS = {
  'Bodoni Moda': "'Bodoni Moda',Didot,'Playfair Display',Georgia,serif",
  'Playfair Display': "'Playfair Display',Didot,Georgia,serif",
  'DM Serif Display': "'DM Serif Display',Georgia,serif",
  'Georgia': "Georgia,'Times New Roman',serif",
  'Roboto Mono': "'Roboto Mono',ui-monospace,'SFMono-Regular',monospace",
  'JetBrains Mono': "'JetBrains Mono',ui-monospace,'SFMono-Regular',monospace",
  'Orbitron': "'Orbitron',ui-sans-serif,sans-serif",
  'System default': "'Roboto',-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif",
};
// ── THE APP'S NAME ──
// Owner: "l would like to also to edit the app name personalcare, so make it when it
// can be editable everywhere." It is one admin setting (Settings -> App name)
// and every screen reads it from here. Nothing in this file spells the name
// out any more, so a rename cannot half-land -- which is precisely how the
// last one went, leaving the old name on the screens nobody thought to check.
//
// The fallback is not decoration: settings arrive over the network, and the
// login screen paints before they land. Without it the very first frame of a
// cold open would have a blank space where the name goes.
// What the app is CALLED, if anything actually knows yet. Three sources, in
// order of freshness: the settings this session fetched, then the name this
// device remembered from the last session (written by index.html's own early
// script, which runs before this file inflates), then nothing.
//
// "Nothing" is a real answer and callers must handle it. Owner: "let's not
// make personalcare to be default name" -- a hardcoded default is exactly what made
// the loading screen keep saying the old name after he had renamed the app,
// because the loader is on screen while the settings request is still in
// flight, so the default was all it could ever show.
function brandNameKnown(){
  const n = STATE.settings && typeof STATE.settings.brandName === 'string'
    ? STATE.settings.brandName.trim() : '';
  if (n) return n;
  const cached = typeof window.__brandCached === 'string' ? window.__brandCached.trim() : '';
  return cached || '';
}
// For SENTENCES, where a blank would read as a broken string ("Welcome to
// the  app"). The wordmark deliberately does NOT use this -- see
// brandWordmarkHtml().
// Was `|| 'PersonalCare'` -- a real bug, not a design choice: with no
// admin-set brandName yet (a fresh PersonalCare deploy, before the owner has
// opened Admin -> Settings), every sentence-form use of the brand name
// literally rendered the word "PersonalCare". PersonalCare is this app's own real name,
// not an inherited-fork placeholder, so it is the correct fallback here --
// unlike the wordmark below, which stays blank on purpose.
function brandName(){
  return brandNameKnown() || 'PersonalCare';
}
var BRAND_CACHE_KEY = 'personalcare_brand_name';
// The wordmark: just the name, in caps. Used to split off the LAST letter
// into an accent colour ("CHIP+Z") -- a pun specific to PersonalCare's own name
// that means nothing for any other brand, dropped per the owner's "don't
// use anything that was PersonalCare" instruction rather than carried over as a
// rule that happens to have one letter highlighted for no reason.
// The wordmark shows the name or NOTHING. It is the one place a guess is
// worse than a blank: a blank for the half-second before settings land reads
// as the logo loading, while the wrong name reads as the rename not having
// worked -- which is precisely the report that started this.
function brandWordmarkHtml(){
  const n = brandNameKnown().toUpperCase();
  return n ? esc(n) : '';
}
// Paints the name into the places that are NOT re-rendered from JavaScript:
// index.html's own static markup (the pre-launch countdown gate is the only
// [data-brandmark] left -- the loading screen's own wordmark was dropped
// along with the rest of its PersonalCare-derived design) and the browser/tab
// title. Called once the settings land, and safe to call again -- it only
// ever writes.
//
// The document title is as far as a running app can go. manifest.json's own
// `name` and the og: tags are read by Chrome at install time and by link
// crawlers, both of which see the STATIC file and never run a line of this
// code, so those two carry the name at deploy time and a rename needs a
// frontend redeploy to reach them.
function applyBrandName(){
  const known = brandNameKnown();
  if (!known) return;   // nothing to say yet; leave the blanks blank
  document.querySelectorAll('[data-brandmark]').forEach(el => { el.innerHTML = brandWordmarkHtml(); });
  document.querySelectorAll('.home-brand-title').forEach(el => { el.textContent = known; });
  try { document.title = pgOpen() ? known + ' Pay' : known; } catch (_) {}
  // Remember it for the next launch. This is the whole fix for "on start up
  // loader it was still saying personalcare": the loading screen paints long before
  // /public/settings answers, so the only way it can show the right name is
  // to already know it. Written on every apply, so a rename reaches the
  // loader on the boot AFTER the one that learned it -- there is no earlier
  // moment available to a screen that is up before the network answers.
  try {
    if (window.__brandCached !== known) {
      localStorage.setItem(BRAND_CACHE_KEY, known);
      window.__brandCached = known;
    }
  } catch (_) {}
}
function sanitizePhoneInput(el){
  let digits = el.value.replace(/\D/g, '');
  if (!authCountryIsHome() && (el.id === 'loginPhone' || el.id === 'regPhone')) {
    const c = authCountryInfo();
    if (digits.length > c.max && digits.startsWith(c.dial)) digits = digits.slice(c.dial.length);
    const keep = ACCOUNT_RULES[c.iso] && ACCOUNT_RULES[c.iso].zero === 'keep';   // Cote d'Ivoire / Benin: the 0 is part of the number
    el.value = digits.slice(0, keep ? c.max : c.max + 1); return;
  }
  const len = localLen(), d = dial();
  if (digits.startsWith(d) && digits.length > len) digits = digits.slice(d.length);
  const maxDigits = digits.startsWith('0') ? len + 1 : len;
  if (digits.length > maxDigits) digits = digits.slice(0, maxDigits);
  el.value = digits;
}
function $(id){ return document.getElementById(id); }

// ── STATE ──
var STATE = { user: null, account: null, settings: null, products: null, investments: null,
  teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null, refCode: null, page: 'home',
  // Codex-caught real bug: on a shared device, a request started by member A
  // (e.g. the live-refresh poll, or a tab opened right before logout) could
  // still be in flight when A logs out and B logs in on the same page load --
  // there was nothing stopping that stale response from landing and writing
  // A's balance/investments/team into STATE right after enterApp() just
  // populated it with B's data. Bumped on every auth transition (doLogout()
  // and the snow-auth handler below); api()/post() capture the epoch before
  // the network call and discard the response if it's changed by the time
  // the response lands, so every existing `if (r.status === 'success')
  // STATE.x = ...` call site is automatically safe with no per-site changes.
  authEpoch: 0 };

// The dark bottom-pill toast USED TO LIVE HERE and is gone. Owner: "no more
// saying other stuffs of old small notifies, l nolonger need those dark tiny
// notifies you already know that we have a pop up card with [the warning
// sign]." Every one of its ~30 call sites now goes to window.notify() further
// down -- the same alert card the rest of the app uses.
//
// Nothing may reintroduce a `function toast` here: `notify` is defined as
// window.notify, and a top-level function of either name would shadow it for
// every unqualified call in this file.

// A session ends on real inactivity, even when background polls still succeed.
try { window._suppressAutofillLogin = sessionStorage.getItem('personalcare_relogin_required') === '1'; } catch (_) {}
var _memberSession = window.createPersonalCareIdleSession('personalcare_member_session', function(){
  window._triedAutoSignIn = true;
  document.querySelectorAll('.sheet-bg.show,.modal-bg.show,.pay-page.show,#msgDetailBg.show').forEach(el => el.classList.remove('show'));
  unlockBodyScroll();
  resetOverlayState();
  hideLoadingScreen();
  $('app').style.display = 'none';
  $('authScreen').style.display = '';
  // {auto:true} -- see doLogout()'s own comment on why an idle timeout must
  // NOT permanently disable Chrome's autofill-then-submit convenience the
  // way a deliberate "Log Out" tap does.
  window.doLogout({ auto: true }).catch(() => {});
  notify(window._sessionFailureMessage || 'Your session ended. Please log in again. If this repeats, check automatic date and time on your phone.');
  window._sessionFailureMessage = '';
}, () => post('/auth/session/activity', {}));
// ── The dark "Loading" box (spinning rings) and the "No more data" tick box ──
// A page or full page that is opened asks for data; any read that starts in the next 0.9 s shows the box, which stays at least 0.45 s.
var _ckLoadUntil = 0, _ckLoadCount = 0, _ckLoadShownAt = 0, _ckLoadHideTimer = null, _ckOkTimer = null;
function ckExpectLoad(){ _ckLoadUntil = Date.now() + 900; }
function ckBox(){
  let b = document.getElementById('ckBox');
  if (!b) { b = document.createElement('div'); b.id = 'ckBox'; b.className = 'ck-box'; document.body.appendChild(b); }
  return b;
}
var _ckLoadGuard = null;
function ckLoadBegin(){
  _ckLoadCount++;
  // A read that never answers (no signal, server down) must not leave the box on screen: it goes after 12 seconds.
  if (_ckLoadGuard) clearTimeout(_ckLoadGuard);
  _ckLoadGuard = setTimeout(() => { _ckLoadGuard = null; _ckLoadCount = 0; _ckAuthBox = false; const b = document.getElementById('ckBox'); if (b && b.classList.contains('ck-box-load')) b.classList.remove('show'); }, 12000);
  if (_ckLoadCount !== 1) return;
  if (_ckLoadHideTimer) { clearTimeout(_ckLoadHideTimer); _ckLoadHideTimer = null; }
  if (_ckOkTimer) { clearTimeout(_ckOkTimer); _ckOkTimer = null; }
  const b = ckBox(); b.className = 'ck-box ck-box-load'; b.innerHTML = '<span class="ck-spin"></span>';
  void b.offsetWidth; b.classList.add('show'); _ckLoadShownAt = Date.now();
}
function ckLoadEnd(){
  _ckLoadCount = Math.max(0, _ckLoadCount - 1);
  if (_ckLoadCount) return;
  if (_ckLoadGuard) { clearTimeout(_ckLoadGuard); _ckLoadGuard = null; }
  const left = Math.max(0, 450 - (Date.now() - _ckLoadShownAt));
  _ckLoadHideTimer = setTimeout(() => {
    _ckLoadHideTimer = null;
    const b = document.getElementById('ckBox');
    if (!_ckLoadCount && b && b.classList.contains('ck-box-load')) b.classList.remove('show');
  }, left);
}
var _ckOkPending = null, _ckOkPoll = null;
// The tick box waits until every read that the page asked for has finished, then shows once.
window.ckSuccessToast = function(text){
  _ckOkPending = text;
  if (_ckOkPoll) return;
  const tick = () => {
    _ckOkPoll = null;
    if (_ckLoadCount > 0 || Date.now() < _ckLoadUntil) { _ckOkPoll = setTimeout(tick, 120); return; }
    const t = _ckOkPending; _ckOkPending = null; if (!t) return;
    const b = ckBox();
    b.className = 'ck-box ck-box-ok';
    b.innerHTML = '<svg viewBox="14 12 93 68" aria-hidden="true"><path fill="#fff" d="M41.3 79.0C40.9 78.9 40.6 78.7 40.2 78.3C39.5 77.7 34.6 72.9 32.2 70.3C31.4 69.6 28.6 66.7 25.8 63.9C23.1 61.0 20.1 58.0 19.3 57.2C18.4 56.3 17.0 54.8 16.1 53.9C14.4 52.2 14.3 52.1 13.8 50.9C13.2 49.8 13.2 49.8 13.2 48.4C13.2 47.0 13.2 46.9 13.5 46.4C13.7 46.0 13.9 45.5 14.0 45.2C14.6 43.6 16.6 42.6 17.7 43.4C17.9 43.5 18.3 43.7 18.6 43.9C19.0 44.0 19.4 44.3 19.7 44.5C19.9 44.7 20.3 45.0 20.5 45.1C20.7 45.2 20.9 45.4 21.0 45.5C21.1 45.6 21.3 45.8 21.6 45.9C21.8 46.0 22.2 46.3 22.5 46.6C22.8 46.8 23.0 47.0 23.1 47.0C23.2 47.0 23.4 47.2 23.7 47.4C24.0 47.7 24.4 47.9 24.6 48.0C24.7 48.1 25.0 48.3 25.1 48.5C25.2 48.6 25.6 48.8 25.8 49.0C26.1 49.1 26.5 49.4 26.7 49.6C27.0 49.8 27.3 50.0 27.3 50.0C27.4 50.0 27.6 50.2 27.8 50.3C28.0 50.5 28.4 50.8 28.7 51.0C29.0 51.2 29.3 51.4 29.4 51.5C29.5 51.6 29.8 51.8 30.1 52.0C30.5 52.2 30.7 52.4 30.8 52.5C30.8 52.5 31.1 52.8 31.4 52.9C31.7 53.1 32.0 53.4 32.2 53.5C32.3 53.6 32.5 53.8 32.7 53.9C32.9 54.0 33.3 54.3 33.5 54.5C33.8 54.7 34.2 55.0 34.3 55.1C34.5 55.2 34.8 55.4 35.0 55.6C35.2 55.7 35.6 56.0 35.8 56.1C36.0 56.2 36.2 56.4 36.3 56.5C36.4 56.6 36.7 56.8 37.0 57.0C37.2 57.1 37.6 57.4 37.8 57.6C38.0 57.7 38.3 58.0 38.5 58.1C38.7 58.2 39.0 58.4 39.2 58.5C39.4 58.7 40.0 59.1 40.6 59.4C42.0 60.1 42.7 60.2 43.6 59.6C43.8 59.5 44.3 59.2 44.6 59.1C45.0 59.0 45.5 58.7 45.7 58.4C46.0 58.2 46.2 58.0 46.3 58.0C46.3 58.0 46.6 57.8 46.9 57.5C47.2 57.3 47.7 56.8 48.0 56.5C48.4 56.2 48.9 55.8 49.2 55.5C49.4 55.3 49.8 55.1 49.9 55.0C50.1 54.9 50.4 54.6 50.7 54.4C51.0 54.1 51.5 53.7 51.8 53.5C52.8 52.7 53.6 51.9 54.0 51.6C54.2 51.4 54.5 51.2 54.6 51.1C54.7 51.0 55.1 50.8 55.4 50.5C56.6 49.4 57.0 49.1 57.3 48.9C57.5 48.8 57.8 48.5 58.0 48.4C58.3 48.1 59.1 47.4 60.1 46.6C60.4 46.3 60.9 45.9 61.1 45.7C61.4 45.5 61.7 45.2 62.0 45.0C62.2 44.9 62.5 44.6 62.8 44.4C63.0 44.2 63.5 43.8 63.8 43.5C64.7 42.8 65.7 42.0 66.1 41.6C66.3 41.4 66.7 41.1 66.9 40.9C67.2 40.8 67.4 40.5 67.5 40.4C67.6 40.4 67.8 40.2 68.0 40.0C68.2 39.9 68.6 39.6 68.9 39.4C69.2 39.1 69.7 38.7 69.9 38.5C70.1 38.3 70.6 37.9 71.0 37.6C71.3 37.3 71.8 36.9 72.0 36.7C72.3 36.4 72.7 36.1 72.9 36.0C73.1 35.9 73.4 35.6 73.7 35.4C73.9 35.2 74.4 34.8 74.7 34.5C75.1 34.2 75.7 33.7 76.0 33.5C76.2 33.3 76.8 32.8 77.1 32.5C77.4 32.3 77.9 31.9 78.2 31.6C78.4 31.4 78.8 31.1 79.0 31.0C79.3 30.8 79.6 30.5 79.9 30.3C80.1 30.1 80.6 29.7 80.9 29.4C81.8 28.7 82.6 28.1 83.1 27.6C83.4 27.4 83.7 27.1 83.8 27.0C84.1 26.9 84.5 26.5 85.6 25.5C85.8 25.3 86.2 25.0 86.4 24.9C86.5 24.8 86.8 24.6 87.0 24.4C87.1 24.3 87.6 23.9 87.9 23.6C88.3 23.3 88.8 22.9 89.1 22.6C89.3 22.4 89.7 22.1 89.9 22.0C90.1 21.9 90.5 21.6 90.7 21.4C91.0 21.1 91.5 20.7 91.8 20.4C92.6 19.8 93.5 19.0 94.0 18.6C94.3 18.4 94.6 18.1 94.8 17.9C95.1 17.8 95.3 17.6 95.4 17.5C95.5 17.4 95.7 17.1 96.0 17.0C96.5 16.6 97.3 16.0 97.7 15.6C97.9 15.4 98.2 15.1 98.5 15.0C98.7 14.8 98.9 14.6 98.9 14.5C99.0 14.5 99.2 14.3 99.4 14.2C99.6 14.1 99.9 13.8 100.2 13.6C101.4 12.4 102.6 11.9 104.4 12.0C105.7 12.1 105.9 12.2 106.2 13.2C106.8 15.3 106.6 15.9 103.5 19.0C102.2 20.4 99.3 23.3 97.1 25.5C94.9 27.8 91.5 31.2 89.6 33.1C86.4 36.4 81.0 41.8 77.6 45.2C76.8 46.1 73.7 49.3 70.6 52.4C67.6 55.5 64.3 58.9 63.3 59.9C62.3 60.8 60.7 62.5 59.7 63.5C58.8 64.5 55.9 67.4 53.4 69.9C46.7 76.7 45.4 78.0 45.3 78.0C45.3 78.0 45.0 78.2 44.8 78.4C44.5 78.6 44.1 78.8 43.9 78.9C43.6 79.0 43.3 79.0 43.1 79.1C42.6 79.2 42.0 79.2 41.3 79.0Z"/></svg><span>' + esc(t) + '</span>';
    void b.offsetWidth; b.classList.add('show');
    if (_ckOkTimer) clearTimeout(_ckOkTimer);
    _ckOkTimer = setTimeout(() => { _ckOkTimer = null; b.classList.remove('show'); }, 2000);
  };
  _ckOkPoll = setTimeout(tick, 120);
};
// A figure that counts up (or down) to its value instead of jumping: the Available balance when Deposit/Withdraw open, and the Pay / Withdraw
// buttons as the amount is typed.
function ckTween(el, to, fmt, ms){
  if (!el) return;
  if (el._raf) { cancelAnimationFrame(el._raf); el._raf = 0; }
  const from = Number.isFinite(el._v) ? el._v : 0;
  if (from === to || typeof requestAnimationFrame !== 'function') { el.textContent = fmt(to); el._v = to; return; }
  const t0 = performance.now();
  const step = now => {
    const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    const v = k >= 1 ? to : from + (to - from) * e;
    el.textContent = fmt(v); el._v = v;
    if (k < 1) el._raf = requestAnimationFrame(step); else el._raf = 0;
  };
  el._raf = requestAnimationFrame(step);
}
// How long the Available / Balance figure, and the Pay / Withdraw buttons as an amount is typed, take to count: the admin's setting (seconds), 3 by default.
function ckBalanceMs(){ return Math.min(15000, Math.max(1000, (Number((STATE.settings || {}).balanceCountSeconds) || 3) * 1000)); }
var _apiPending = new Map();
// The server's clock against this phone's: any answer that carries serverNow (the investments list) refreshes it. The settlement countdown
// counts to midnight on the SERVER's clock, so a phone set minutes fast or slow still shows the real time left.
var _clockSkew = 0, _clockRtt = Infinity, _clockAt = 0;
function ckSyncClock(serverNow, sentAt, gotAt){
  const rtt = gotAt - sentAt;
  if (!(Number.isFinite(serverNow) && rtt >= 0 && rtt < 5000)) return;
  if (rtt <= _clockRtt * 1.5 + 50 || gotAt - _clockAt > 60000) { _clockSkew = serverNow - (sentAt + gotAt) / 2; _clockRtt = rtt; _clockAt = gotAt; }
}
function ckNow(){ return Date.now() + _clockSkew; }
function api(path, opts){
  const tracked = Date.now() < _ckLoadUntil && !(opts && (opts.quiet || opts.body || opts.signal || (opts.method && opts.method !== 'GET')));   // quiet: a read in the background never raises the loading box
  if (tracked) ckLoadBegin();
  const sentAt = Date.now();
  const pr = apiShared(path, opts);
  pr.then(r => { if (r && typeof r.serverNow === 'number') ckSyncClock(r.serverNow, sentAt, Date.now()); }, () => {});
  if (tracked) pr.then(ckLoadEnd, ckLoadEnd);
  return pr;
}
function apiShared(path, opts){
  opts = opts || {};
  // Share only concurrent reads. Payments and all other writes always run once
  // per explicit call, and reads are never cached across account changes.
  if (opts.body || opts.signal || (opts.method && opts.method !== 'GET')) return apiRequest(path, opts);
  const key = STATE.authEpoch + ':' + path;
  if (_apiPending.has(key)) return _apiPending.get(key);
  const pending = apiRequest(path, opts).finally(() => { if (_apiPending.get(key) === pending) _apiPending.delete(key); });
  _apiPending.set(key, pending); return pending;
}
// ── API ──
async function apiRequest(path, opts){
  opts = opts || {};
  // Captured before the network round-trip, checked after -- if a logout or
  // a different user's login happened while this request was in flight (see
  // STATE.authEpoch's own comment), the response belongs to a session that
  // no longer exists on screen and must never be written into STATE.
  // /public/* endpoints are exempt: they're not per-user (settings,
  // products, banners, the About article), so they can never leak one
  // member's data into another's session -- and boot()'s very first
  // /public/settings + /public/products fetch always races the app's own
  // first snow-auth firing (which bumps the epoch unconditionally, see
  // below), so gating them here would discard that legitimate boot data
  // every single page load.
  const isPublicCall = path.indexOf('/public/') === 0;
  if (!isPublicCall && STATE.user && path !== '/auth/session/logout' && !_memberSession.check()) return { status:'error', message:'Session expired. Log in again.' };
  const startEpoch = STATE.authEpoch;
  // ── Content-Type ONLY WHEN THERE IS A BODY ──
  // MEASURED (test-boot-speed.py, against a real cross-origin server):
  // `Content-Type: application/json` is not a CORS-safelisted request
  // header, so sending it turns even a plain GET into a PREFLIGHTED request
  // -- an OPTIONS round trip before every single call, per URL. With eight
  // reads on the boot path that was eight wasted round trips, on the one
  // connection where latency costs the most.
  //
  // It was never needed on a GET: there is no body to describe. Express's
  // JSON parser only runs when a body is present, so nothing on the server
  // depends on it either. The harness proves both directions -- with the
  // header the server logs ['OPTIONS','GET'], without it ['GET'], same
  // answer.
  //
  // POSTs still send it, and their preflight is now cached for a day
  // (cors({maxAge}) in server.js) rather than Chromium's five-second
  // default.
  const headers = Object.assign({}, opts.headers || {});
  if (opts.body != null && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (opts.signal) {
    if (opts.signal.aborted) abort();
    else opts.signal.addEventListener('abort', abort, { once: true });
  }
  const timeout = setTimeout(abort, Number(opts.timeoutMs) || 45000);
  let data, tokenAbort;
  try {
    if (window.fbAuth && window.fbAuth.currentUser) {
      try {
        const token = await Promise.race([
          window.fbAuth.currentUser.getIdToken(),
          new Promise((_, reject) => {
            tokenAbort = () => reject(new Error('Authentication request timed out'));
            if (controller.signal.aborted) tokenAbort();
            else controller.signal.addEventListener('abort', tokenAbort, { once: true });
          })
        ]);
        headers['Authorization'] = 'Bearer ' + token;
      } catch (e) { if (controller.signal.aborted) throw e; }
      finally { if (tokenAbort) controller.signal.removeEventListener('abort', tokenAbort); }
    }
    if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', stale: true, message: 'Session changed' };
    const resp = await fetch(API_BASE + path, Object.assign({}, opts, { headers, signal: controller.signal }));
    data = await resp.json();
    if (resp.status === 401 && !isPublicCall && STATE.authEpoch === startEpoch && STATE.user) {
      window._sessionFailureMessage = 'Your login session was rejected. Please log in again. If this continues, contact support.';
      _memberSession.expire();
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid response');
    if (!isPublicCall && data.code === 'MAINTENANCE') { STATE.settings = Object.assign({}, STATE.settings || {}, { maintenanceMode: true, maintenanceMsg: data.message || '', maintenanceMinutes: data.minutes || 30 }); showMaintenanceScreen(); }
  } catch (e) {
    if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', stale: true, message: 'Session changed' };
    return { status: 'error', message: controller.signal.aborted
      ? 'Request timed out. Check Transaction Statement before trying a payment again.'
      : 'Could not reach the server. Check your connection and try again.' };
  } finally {
    clearTimeout(timeout);
    if (opts.signal) opts.signal.removeEventListener('abort', abort);
  }
  // Owner: "l didn't want root domain to work." The server answers every
  // request from a parked address -- the bare domain, its www. form, or
  // anything the admin has retired -- with this code. Handled HERE, in the
  // one place every request passes through, so it cannot matter which call
  // happens to be first: whatever the app was doing, it stops and says so.
  if (data && data.code === 'HOST_PARKED') { showHostParked(data.message); return data; }
  if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', message: 'Session changed', stale: true };
  if (data && typeof data === 'object' && STATE.user) fxLearn(data, path);
  return data;
}
// The money of a member of another country. /account says which country and, once the owner set its rate, which money (`fx`); any other answer that carries `fx` teaches it too. When it
// changes, settings and products are asked again at once so no screen shows an old figure beside the new sign.
var _fxSyncing = false;
function fxLearn(d, path){
  const fx = d.fx && d.fx.symbol ? d.fx : null;
  const key = f => f ? f.code + '|' + f.symbol + '|' + f.tzMin : '';
  if (path === '/account') { const before = key(STATE.fx), pc = STATE.country; STATE.fx = fx; if (d.country) STATE.country = d.country; if (before !== key(fx) || (d.country && d.country !== pc)) fxResync(); }
  else if (fx && !STATE.fx) { STATE.fx = fx; fxResync(); }
}
async function fxResync(){
  if (_fxSyncing) return; _fxSyncing = true;
  try {
    const r = await Promise.all([api('/public/settings', { quiet: true }), api('/public/products', { quiet: true })]);
    if (r[0] && r[0].status === 'success') STATE.settings = r[0].settings || {};
    if (r[1] && r[1].status === 'success') STATE.products = r[1].products;
    if (STATE.user && !_openSheetTitle && typeof showPage === 'function' && STATE.page) { try { showPage(STATE.page); } catch (_) {} }
  } catch (_) {} finally { _fxSyncing = false; }
}
// A plain, final screen. Not notify(): a dialog with an OK button implies
// there is something behind it to go back to, and on this address there is
// nothing -- no amount of tapping will make the app work here. The loading
// screen is taken down with it, or this would sit behind a spinner that
// never stops.
var _hostParkedShown = false;
function showHostParked(msg){
  if (_hostParkedShown) return;
  _hostParkedShown = true;
  try {
    const ls = $('loadingScreen'); if (ls) ls.style.display = 'none';
    const app = $('app'); if (app) app.style.display = 'none';
    const auth = $('authScreen'); if (auth) auth.style.display = 'none';
  } catch(_){}
  // ...and then make it STICK. Hiding the three screens once is not enough:
  // a Firebase session restore landing a moment later runs enterApp(), which
  // shows #app again, and the member is then looking at a half-painted app
  // on an address where every single request is refused. Caught by
  // test-region-currency.py's parked scenario the moment this notice started
  // appearing earlier than it used to. A stylesheet rule with !important
  // beats the inline style any later code can set, which an inline style set
  // from here does not.
  try {
    const st = document.createElement('style');
    st.textContent = '#loadingScreen,#app,#authScreen{display:none !important}';
    document.head.appendChild(st);
  } catch(_){}
  const host = (typeof location !== 'undefined' && location.hostname) || '';
  const box = document.createElement('div');
  box.id = 'hostParked';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--snow-canvas,#fbf1e8);');
  box.innerHTML = `<div style="max-width:340px;text-align:center;">
    <div style="font-size:26px;font-weight:800;margin-bottom:12px;">${esc(brandName())}</div>
    <div style="font-size:16px;line-height:1.55;color:var(--snow-ink,#1a1310);">${esc(msg || 'This address does not serve the app.')}</div>
    ${host ? `<div style="font-size:13px;margin-top:14px;color:var(--snow-muted,#8c7f76);">You opened <b>${esc(host)}</b>.</div>` : ''}
  </div>`;
  document.body.appendChild(box);
}
function post(path, body){ return api(path, { method: 'POST', body: JSON.stringify(body || {}) }); }

// ── AUTH ──
// The local (national) digits for THIS region -- the dialling code or the
// leading 0 taken off, and the right length or nothing. Mirrors
// localDigits() in server.js.
function localDigits(raw){
  const d = dial(), len = localLen();
  const s = String(raw||'').replace(/\D/g,'');
  if (s.startsWith(d) && s.length === d.length + len) return s.slice(d.length);
  if (s.startsWith('0') && s.length === len + 1) return s.slice(1);
  if (s.length === len) return s;
  return null;
}
// The synthetic address this account signs in to Firebase with. It MUST
// produce exactly the same string as phoneToEmail() in server.js, or a
// member would create one account and then log in looking for another.
// Uganda keeps the bare local digits it has always used, so no existing
// login changes; every other region carries its dialling code, because the
// same local number exists in more than one country and the bare digits
// alone would put a Kenyan inside a Ugandan's account.
// The login address for a number, in THIS region's shape. Must match
// server.js's phoneToEmail() exactly, character for character -- they are
// two implementations of one string, and a disagreement means a member
// creates one Firebase account and then signs in looking for another.
//
// `usesBareLocal` comes from the server (publicRegionView) because the
// answer depends on the FOUNDING region's dialling code, which the app
// cannot see. The `!== false` default keeps the bare form when talking to a
// server that is a deploy behind and does not send the flag -- that is the
// shape every account created before regions existed already has.
function phoneToEmail(phone){
  return loginAddressFor(phone, true);
}
function loginAddressFor(phone, bare){
  if (/^\+/.test(String(phone)) && String(phone).indexOf('+' + dial()) !== 0) return String(phone).replace(/[^\d+]/g, '') + '@personalcare-platform.com';   // another country: the full international number
  const local = localDigits(phone) || String(phone).replace(/\D/g,'').replace(/^0+/, '');
  return (bare ? local : dial() + local) + '@personalcare-platform.com';
}
// Every address this number could have been registered under, most likely
// first. Firebase folds "no such account" into the same
// auth/invalid-credential as a wrong password, so a member locked out by a
// region setting changing under him is indistinguishable from someone
// typing the wrong password -- he just sees "Incorrect phone number or
// password" for a password that is correct, which is exactly what was
// reported from a live subdomain.
//
// So sign-in tries the other shape too. Deliberately only the two shapes for
// THIS region -- never another country's -- so it cannot become a way to
// sign in to a Kenyan account on the Ugandan site.
function loginAddressCandidates(phone){
  // One address is enough now: the server reduces whatever it is given
  // (national or international shape) to the same canonical number, so there
  // is no second spelling to try. Trying two would also count every wrong
  // password twice toward the server's lockout.
  return [loginAddressFor(phone, true)];
}
function cleanPhone(raw){
  const local = localDigits(raw);
  if (!local) return null;
  const pfx = regionPrefixes();
  if (pfx.length && !pfx.some(p => local.startsWith(p))) return null;
  return dialPlus() + local;
}
// ── COUNTRY OF THE ACCOUNT NUMBER (sign-up and login only) ──
// Money, deposits and withdrawals are unchanged -- they keep the region's own mobile-money number rules (cleanPhone above). This is only
// the number a member opens an account with. Same list as the server's ACCOUNT_COUNTRIES (test-account-countries.js keeps them equal).
// The countries the picker offers: Uganda (the base) and the ten with their own money. The longer list stays so a member who signed up in another country earlier can still sign in.
var OFFERED_COUNTRIES = ['UG', 'NG', 'ET', 'RW', 'KE', 'TZ', 'ZA', 'ZM', 'TG', 'SN', 'CI', 'BF', 'CM', 'BJ'];
var ACCOUNT_COUNTRIES = [
  ['UG', 'Uganda', '256', 9, 9],
  ['KE', 'Kenya', '254', 9, 9],
  ['TZ', 'Tanzania', '255', 9, 9],
  ['RW', 'Rwanda', '250', 9, 9],
  ['BI', 'Burundi', '257', 8, 8],
  ['SS', 'South Sudan', '211', 9, 9],
  ['CD', 'DR Congo', '243', 9, 9],
  ['ET', 'Ethiopia', '251', 9, 9],
  ['SO', 'Somalia', '252', 7, 9],
  ['SD', 'Sudan', '249', 9, 9],
  ['NG', 'Nigeria', '234', 10, 10],
  ['GH', 'Ghana', '233', 9, 9],
  ['CI', "Cote d'Ivoire", '225', 10, 10],
  ['SN', 'Senegal', '221', 9, 9],
  ['CM', 'Cameroon', '237', 9, 9],
  ['AO', 'Angola', '244', 9, 9],
  ['ZM', 'Zambia', '260', 9, 9],
  ['ZW', 'Zimbabwe', '263', 9, 9],
  ['MW', 'Malawi', '265', 7, 9],
  ['MZ', 'Mozambique', '258', 9, 9],
  ['BW', 'Botswana', '267', 7, 8],
  ['NA', 'Namibia', '264', 7, 9],
  ['ZA', 'South Africa', '27', 9, 9],
  ['EG', 'Egypt', '20', 10, 10],
  ['MA', 'Morocco', '212', 9, 9],
  ['DZ', 'Algeria', '213', 9, 9],
  ['TN', 'Tunisia', '216', 8, 8],
  ['US', 'United States / Canada', '1', 10, 10],
  ['GB', 'United Kingdom', '44', 10, 10],
  ['IE', 'Ireland', '353', 9, 9],
  ['FR', 'France', '33', 9, 9],
  ['DE', 'Germany', '49', 10, 11],
  ['ES', 'Spain', '34', 9, 9],
  ['IT', 'Italy', '39', 9, 10],
  ['NL', 'Netherlands', '31', 9, 9],
  ['BE', 'Belgium', '32', 9, 9],
  ['SE', 'Sweden', '46', 7, 9],
  ['NO', 'Norway', '47', 8, 8],
  ['DK', 'Denmark', '45', 8, 8],
  ['CH', 'Switzerland', '41', 9, 9],
  ['TR', 'Turkey', '90', 10, 10],
  ['AE', 'United Arab Emirates', '971', 9, 9],
  ['SA', 'Saudi Arabia', '966', 9, 9],
  ['QA', 'Qatar', '974', 8, 8],
  ['KW', 'Kuwait', '965', 8, 8],
  ['IN', 'India', '91', 10, 10],
  ['PK', 'Pakistan', '92', 10, 10],
  ['BD', 'Bangladesh', '880', 10, 10],
  ['CN', 'China', '86', 11, 11],
  ['JP', 'Japan', '81', 10, 10],
  ['KR', 'South Korea', '82', 9, 10],
  ['SG', 'Singapore', '65', 8, 8],
  ['MY', 'Malaysia', '60', 9, 10],
  ['ID', 'Indonesia', '62', 9, 11],
  ['PH', 'Philippines', '63', 10, 10],
  ['TH', 'Thailand', '66', 9, 9],
  ['VN', 'Vietnam', '84', 9, 9],
  ['AU', 'Australia', '61', 9, 9],
  ['NZ', 'New Zealand', '64', 8, 10],
  ['BR', 'Brazil', '55', 10, 11],
  ['MX', 'Mexico', '52', 10, 10],
  ['TG', 'Togo', '228', 8, 8],
  ['BF', 'Burkina Faso', '226', 8, 8],
  ['BJ', 'Benin', '229', 8, 10],
  ['AR', 'Argentina', '54', 10, 10],
  ['CO', 'Colombia', '57', 10, 10],
].map(function(r){ return { iso: r[0], name: r[1], dial: r[2], min: r[3], max: r[4] }; });
// The number rules of the fourteen countries (the same table as fx.js PHONE_RULES; test-account-numbers.js keeps them equal): the national number's length, the digits a mobile number starts with,
// and whether the leading 0 belongs to the number (Cote d'Ivoire, Benin) or is only the habit of dialling locally. `ex` is the example shown in the box.
var ACCOUNT_RULES = {
  NG: { len: [10, 10], lead: '^[789]', zero: 'strip', ex: '803 123 4567' },
  ET: { len: [9, 9], lead: '^[79]', zero: 'strip', ex: '911 234 567' },
  RW: { len: [9, 9], lead: '^7', zero: 'strip', ex: '788 123 456' },
  KE: { len: [9, 9], lead: '^(7|1[01])', zero: 'strip', ex: '712 345 678' },
  TZ: { len: [9, 9], lead: '^[67]', zero: 'strip', ex: '754 123 456' },
  ZA: { len: [9, 9], lead: '^[678]', zero: 'strip', ex: '82 123 4567' },
  ZM: { len: [9, 9], lead: '^[79]', zero: 'strip', ex: '97 123 4567' },
  TG: { len: [8, 8], lead: '^[79]', zero: 'strip', ex: '90 12 34 56' },
  SN: { len: [9, 9], lead: '^7', zero: 'strip', ex: '77 123 45 67' },
  CI: { len: [10, 10], lead: '^0[157]', zero: 'keep', ex: '07 12 34 56 78' },
  BF: { len: [8, 8], lead: '^[567]', zero: 'strip', ex: '70 12 34 56' },
  CM: { len: [9, 9], lead: '^6', zero: 'strip', ex: '6 71 23 45 67' },
  BJ: { len: [10, 10], lead: '^01', zero: 'keep', legacy8: '^[4569]', ex: '01 97 12 34 56' }
};
function accountNational(iso, raw){
  const r = ACCOUNT_RULES[iso]; if (!r) return null;
  let d = String(raw == null ? '' : raw).replace(/\D/g, '');
  if (r.zero === 'strip') d = d.replace(/^0+/, '');
  else { d = d.replace(/^0{2,}/, '0'); if (r.legacy8 && d.length === 8 && new RegExp(r.legacy8).test(d)) d = '01' + d; }
  if (d.length < r.len[0] || d.length > r.len[1]) return null;
  return new RegExp(r.lead).test(d) ? d : null;
}
var AUTH_COUNTRY = 'UG';
try { var _pcc = localStorage.getItem('personalcare_country'); if (_pcc && ACCOUNT_COUNTRIES.some(function(c){ return c.iso === _pcc; })) AUTH_COUNTRY = _pcc; } catch (_) {}
function authCountryInfo(iso){ iso = iso || AUTH_COUNTRY; return ACCOUNT_COUNTRIES.find(function(c){ return c.iso === iso; }) || ACCOUNT_COUNTRIES[0]; }
function authCountryIsHome(){ return authCountryInfo().iso === 'UG'; }
// What a member typed in the number box, for the chosen country, as the canonical "+code digits" -- or null.
function authPhone(raw){
  const t = String(raw == null ? '' : raw);
  if (authCountryIsHome()) return cleanPhone(t);
  const c = authCountryInfo();
  let d = t.replace(/\D/g, '');
  if (d.length > c.max && d.startsWith(c.dial)) d = d.slice(c.dial.length);
  if (ACCOUNT_RULES[c.iso]) { const nat = accountNational(c.iso, d); return nat ? '+' + c.dial + nat : null; }
  d = d.replace(/^0+/, '');
  if (d.length < c.min || d.length > c.max) return null;
  return '+' + c.dial + d;
}
function paintAuthCountry(){
  const c = authCountryInfo();
  for (const id of ['loginDial', 'regDial']) { const el = $(id); if (el) el.textContent = c.iso + ' +' + c.dial; }
  for (const id of ['loginPhone', 'regPhone']) {
    const el = $(id); if (!el) continue;
    if (el.dataset.ph0 == null) el.dataset.ph0 = el.getAttribute('placeholder') || '';
    const r = ACCOUNT_RULES[c.iso];
    el.setAttribute('placeholder', r ? r.ex : el.dataset.ph0);   // the shape of a number in that country, instead of the generic words
    sanitizePhoneInput(el);
  }
}
window.openCountryPicker = function(){
  closeCountryPicker();
  const wrap = document.createElement('div'); wrap.id = 'ckCountryPop'; wrap.className = 'ck-langpop ck-countrypop';
  wrap.onclick = e => { if (e.target === wrap) closeCountryPicker(); };
  wrap.innerHTML = '<div class="ck-langcard ck-countrycard"><input id="ckCountrySearch" type="text" placeholder="Search country" autocomplete="off" autocapitalize="off" spellcheck="false" oninput="filterCountryList(this.value)"><div id="ckCountryList"></div></div>';
  document.body.appendChild(wrap);
  filterCountryList('');
};
window.filterCountryList = function(q){
  q = String(q || '').trim().toLowerCase().replace(/^\+/, '');
  const box = $('ckCountryList'); if (!box) return;
  const list = ACCOUNT_COUNTRIES.filter(function(c){ return OFFERED_COUNTRIES.indexOf(c.iso) >= 0 && (!q || c.name.toLowerCase().indexOf(q) >= 0 || String(t(c.name)).toLowerCase().indexOf(q) >= 0 || c.dial.indexOf(q) === 0 || c.iso.toLowerCase() === q); });
  box.innerHTML = list.length ? list.map(function(c){ return '<button type="button" class="' + (c.iso === AUTH_COUNTRY ? 'on' : '') + '" onclick="pickCountry(\'' + c.iso + '\')"><span>' + esc(c.name) + '</span><b>+' + c.dial + '</b></button>'; }).join('') : '<p class="ck-country-none">No country found</p>';
};
function closeCountryPicker(){ const w = $('ckCountryPop'); if (w) w.remove(); }
// A referral code knows the country of the member it belongs to (the server answers it): an invite link, or a code typed in the box, makes THAT country the one on the sign-up screen, so a link
// shared by a member in Ethiopia opens with Ethiopia. A member's own pick always wins over a code they type; a link is an explicit invitation and sets it.
var _authCountryPicked = false, _refCountryTimer = null, _refCountryFor = '';
async function applyReferralCountry(code, force){
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4 || code === _refCountryFor) return;
  if (!force && _authCountryPicked) return;
  _refCountryFor = code;
  try {
    const r = await api('/public/referral-country?code=' + encodeURIComponent(code), { quiet: true });
    if (!r || r.status !== 'success' || !r.country || OFFERED_COUNTRIES.indexOf(r.country) < 0) { _refCountryFor = ''; return; }
    if (!force && _authCountryPicked) return;
    if (r.country === AUTH_COUNTRY) return;
    AUTH_COUNTRY = r.country;
    try { localStorage.setItem('personalcare_country', r.country); } catch (_) {}
    paintAuthCountry();
  } catch (_) { _refCountryFor = ''; }
}
window.referralCountryHint = function(v){ clearTimeout(_refCountryTimer); _refCountryTimer = setTimeout(function(){ applyReferralCountry(v, false); }, 450); };
window.pickCountry = function(iso){
  if (!ACCOUNT_COUNTRIES.some(function(c){ return c.iso === iso; })) return;
  _authCountryPicked = true;
  AUTH_COUNTRY = iso;
  try { localStorage.setItem('personalcare_country', iso); } catch (_) {}
  closeCountryPicker(); paintAuthCountry();
};
function showAuthTab(tab){
  $('loginPane').style.display = tab === 'login' ? '' : 'none';
  $('registerPane').style.display = tab === 'register' ? '' : 'none';
  // The new form always starts from the top, so a taller form never leaves the page scrolled and the picture jumping into place.
  try { window.scrollTo(0, 0); const sc = document.querySelector('#authHero .va-scroll'); if (sc) sc.scrollTop = 0; } catch (_) {}
  stopSmsCodeListener();
}
// Owner: "on login it should not say please wait, it should say logging
// in... so everywhere saying please wait... it should be removed."
//
// "Please wait" tells the member the app is busy, which they can already see
// from the disabled button -- and tells them nothing about WHAT is happening,
// which is the one thing that makes a two-second pause on a money screen feel
// safe rather than stuck. Every busy button in this file now names its own
// action, so `busy` is a required argument, not a default: adding a new
// loading button and forgetting the label is now a visible blank rather than
// a silent fall back to the wrong words.
// The button keeps its own word (LOGIN / REGISTER) and is only dimmed; the loading box shows over the page while the answer is awaited.
var _ckAuthBox = false;
function ckAuthBoxEnd(){ if (_ckAuthBox) { _ckAuthBox = false; ckLoadEnd(); } }
function setBtnLoading(id, loading, label, busy){
  const btn = $(id);
  btn.disabled = loading;
  btn.textContent = label;
  if (loading && !_ckAuthBox) { _ckAuthBox = true; ckLoadBegin(); }
  else if (!loading) ckAuthBoxEnd();
}
function fbErrMsg(e){
  const code = e && e.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'Incorrect phone number or password.';
  if (code === 'auth/user-not-found') return 'No account found for that number.';
  if (code === 'auth/email-already-in-use') return 'An account with that number already exists.';
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Try again shortly.';
  // A weak connection is the commonest real failure here, and without these
  // the member was shown Firebase's own developer text, e.g.
  // "Firebase: Error (auth/network-request-failed)."
  if (code === 'auth/network-request-failed' || code === 'auth/timeout') return 'Could not reach the sign-in service. Check your connection and try again.';
  if (code === 'auth/user-disabled') return 'This account has been disabled. Contact support.';
  if (code === 'auth/invalid-email') return 'Enter a valid mobile number.';
  if (code === 'auth/operation-not-allowed' || code === 'auth/internal-error' || code === 'auth/quota-exceeded' || code === 'auth/app-not-authorized' || code === 'auth/invalid-api-key')
    return 'Sign-in is temporarily unavailable. Please try again shortly.';
  const msg = e && e.message;
  // Any other Firebase code, or its "Firebase: ..." wording, is not for members.
  if (code.indexOf('auth/') === 0 || /^Firebase:/i.test(msg || '')) return 'Something went wrong. Try again.';
  return msg ? msg : 'Something went wrong. Try again.';
}
// ── THE SIGN-IN SERVICE MAY NOT BE THERE ──
// Firebase is a separate <script type="module"> that imports from gstatic
// and awaits setPersistence() before it defines window.fbSignIn/fbAuth. If
// that import or call fails (a blocked or flaky connection on a first visit,
// storage disabled), none of them are ever defined and, worse,
// onAuthStateChanged never runs -- so nothing ever took the loading screen
// down: the app sat on its spinner forever and said nothing. Two guards:
//   - firebaseReady(): login/sign-up wait briefly for it, then say so
//     instead of throwing "window.fbSignIn is not a function" at a member;
//   - a watchdog that, if it has still not appeared, hides the spinner,
//     shows the login screen and says what is wrong. Non-destructive: if
//     Firebase arrives late, its own snow-auth event carries on as normal.
function firebaseReady(maxMs, needs){
  maxMs = Number(window._FIREBASE_READY_MS) || maxMs;
  return new Promise(resolve => {
    const t0 = Date.now();
    (function poll(){
      if (window.fbAuth && window[needs]) return resolve(true);
      if (Date.now() - t0 >= maxMs) return resolve(false);
      setTimeout(poll, 100);
    })();
  });
}
setTimeout(function(){
  if (window.fbAuth) return;
  try {
    hideLoadingScreen();
    if ($('app').style.display === 'none') $('authScreen').style.display = '';
    notify('Could not load the sign-in service. Check your connection, then reload the app.');
  } catch (_) {}
}, Number(window._FIREBASE_WATCHDOG_MS) || 15000);
// ── SAVED-CREDENTIAL AUTO SIGN-IN ──
// Chrome (and other Credential Management API browsers) can silently hand
// back a previously-stored password credential with zero user interaction
// -- the "sign in automatically next visit" behaviour the owner asked for
// after seeing it on another site. This is a real browser API for exactly
// that, not something achievable by just reading autofilled input values
// (browsers deliberately keep autofilled field contents out of reach of
// script for privacy, so there's no DOM-level way to detect/trigger this).
function credManSupported(){
  return !!(window.PasswordCredential && navigator.credentials && navigator.credentials.get && navigator.credentials.store);
}
// The saved username (`id`) is the member's phone number, not the synthetic
// Firebase address. Owner: "Why is Google saving authentication data like
// this, l only wanted it to be without @". An earlier attempt set only the
// cosmetic `name` field and kept the email as `id`, but Android's Google
// Password Manager lists the `id` and ignores `name`, so the
// "<digits>@personalcare-platform.com" kept showing. The Firebase address is a
// pure function of the phone number, so nothing is lost by not storing it:
// tryAutoSignIn() rebuilds it with loginAddressCandidates().
async function storeCredentialIfPossible(email, pass, displayPhone){
  if (!credManSupported()) return;
  const local = displayPhone ? localDigits(displayPhone) : null;
  const id = local ? '0' + local : email;
  try { await navigator.credentials.store(new PasswordCredential({ id, password: pass, name: id })); } catch (_) {}
}
// ── THE LAST SIGNED-IN NUMBER AND PASSWORD, KEPT ON THIS DEVICE ──
// Owner: after a session ends, or after signing out, the number and password stay in the Login boxes so the member only taps Login.
// Only the member who last signed in on this device is kept (the next member to sign in replaces it); nothing signs in by itself.
var SAVED_LOGIN_KEY = 'personalcare_saved_login';
function savedLoginGet(){
  try {
    const raw = localStorage.getItem(SAVED_LOGIN_KEY); if (!raw) return null;
    const o = JSON.parse(decodeURIComponent(escape(atob(raw))));
    return o && typeof o.phone === 'string' && typeof o.pass === 'string' ? o : null;
  } catch (_) { return null; }
}
function savedLoginSet(phone, pass){
  try {
    if (!authPhone(phone) || !pass) return;
    localStorage.setItem(SAVED_LOGIN_KEY, btoa(unescape(encodeURIComponent(JSON.stringify({ phone: String(phone).trim(), pass: String(pass), c: AUTH_COUNTRY })))));
  } catch (_) {}
}
// A password that no longer works (changed elsewhere, or reset by the admin) is forgotten; the number stays.
function savedLoginDropPass(){
  const o = savedLoginGet(); if (!o) return;
  try { localStorage.setItem(SAVED_LOGIN_KEY, btoa(unescape(encodeURIComponent(JSON.stringify({ phone: o.phone, pass: '' }))))); } catch (_) {}
}
function savedLoginFill(force){
  const o = savedLoginGet(), ph = $('loginPhone'), pw = $('loginPassword');
  if (!o || !ph || !pw) return;
  if (!force && (ph.value || pw.value)) return;   // never over what someone has typed
  if (o.c && o.c !== AUTH_COUNTRY && ACCOUNT_COUNTRIES.some(function(c){ return c.iso === o.c; })) { AUTH_COUNTRY = o.c; paintAuthCountry(); }
  ph.value = o.phone; pw.value = o.pass;
}
document.addEventListener('input', e => {
  // Typing a different number: the kept password belongs to the other number, so it goes from the box.
  if (!e.target || e.target.id !== 'loginPhone') return;
  const o = savedLoginGet(), pw = $('loginPassword');
  if (o && pw && o.pass && pw.value === o.pass && String(e.target.value).replace(/\D/g,'').replace(/^0+/,'') !== String(o.phone).replace(/\D/g,'').replace(/^0+/,'')) pw.value = '';
});
window.doLogin = async function(){
  if (window._loginInProgress) return;
  window._loginInProgress = true;
  try {
  if (window._logoutPromise) await window._logoutPromise;
  const phone = authPhone($('loginPhone').value);
  const pass = $('loginPassword').value;
  if (!phone) return notify('Please enter a valid phone number');
  if (!pass) return notify('Enter your password.');
  setBtnLoading('loginBtn', true, 'Login', 'Logging in…');
  window._pendingLoginSuccess = true;
  try {
    // Tries this region's address, then the other shape for the same region
    // -- see loginAddressCandidates(). The LAST error is the one reported, so
    // a genuinely wrong password still reads as a wrong password.
    if (!(await firebaseReady(8000, 'fbSignIn'))) throw new Error('Sign-in is not available right now. Check your connection and try again.');
    const tries = loginAddressCandidates(phone);
    let email = tries[0], lastErr = null;
    for (const cand of tries) {
      try { await window.fbSignIn(cand, pass); email = cand; lastErr = null; break; }
      catch (e) {
        lastErr = e;
        // Only an "address not known / credentials rejected" answer is worth
        // retrying under a different address. A throttle, a network failure
        // or a disabled account means stop.
        const code = (e && e.code) || '';
        if (code !== 'auth/invalid-credential' && code !== 'auth/wrong-password' && code !== 'auth/user-not-found') break;
      }
    }
    if (lastErr) throw lastErr;
    await handleMemberAuth(window.fbAuth && window.fbAuth.currentUser);
    if (!STATE.user || !STATE.account) { window._pendingLoginSuccess = false; return; }
    // "Remember me" (Main.dc.html) gates the saved-credential store that
    // drives tryAutoSignIn() on the next visit. Unchecked -> nothing is
    // saved, so the login screen asks again next time.
    const remember = $('rememberMe');
    if (!remember || remember.checked) storeCredentialIfPossible(email, pass, phone);
    savedLoginSet($('loginPhone').value, pass);
  }
  catch (e) {
    window._pendingLoginSuccess = false;
    const bad = e && (e.code === 'auth/invalid-credential' || e.code === 'auth/wrong-password');
    const kept = savedLoginGet();
    if (bad && kept && kept.pass === pass && localDigits(kept.phone) === localDigits(phone)) { savedLoginDropPass(); $('loginPassword').value = ''; }
    notify(fbErrMsg(e));
    setBtnLoading('loginBtn', false, 'Login');
  }
  } finally {
    window._loginInProgress = false;
    if (!window._suppressAutofillLogin) window._autofillLoginTried = false;
    setBtnLoading('loginBtn', false, 'Login');
  }
};
// ── SIGN UP: phone -> OTP -> password -> confirm password ──
// Rebuilt to the owner's exact mockup: ONE screen -- phone, verification
// phone, password, confirmation, trade PIN and invitation code.
// Owner: "l nolonger need such notifies of in page... all notifies in
// middle not bottom" -- was an inline pink box written into #regError,
// sitting inside the form itself. Routed through the same app-wide
// notify() toast every other screen already uses, instead of a second,
// auth-screen-only error pattern. Kept as its own function (rather than
// replacing every call site with notify() directly) purely so nothing
// else about doRegSendOtp()/doRegister() has to change.
function regError(msg){ if (msg) notify(msg); }
// Android Chrome can hand the code straight to the page when the SMS ends
// with the "@host #code" line the server adds (see otpSmsText() in
// server.js): one tap on the system prompt fills the box. Anywhere else the
// feature test fails and nothing changes -- the member just types it.
var _webOtpAbort = null;
function stopSmsCodeListener(){
  if (_webOtpAbort) { try { _webOtpAbort.abort(); } catch (_) {} _webOtpAbort = null; }
}
window.doRegister = async function(){
  const phone = authPhone($('regPhone').value);
  const pass = $('regPassword').value;
  const pass2 = $('regPassword2').value;
  // Referral code box is prefilled from ?ref= (see captureReferralFromUrl)
  // but stays editable -- whatever's in the box at submit time wins,
  // whether that's the link's code, untouched, or something typed by hand.
  // The referral code is optional.
  const referral = $('regReferral').value.trim();
  if (!phone) return regError('Please enter a valid phone number');
  if (!pass || pass.length < 6) return regError('Password must be at least 6 characters.');
  if (pass !== pass2) return regError('The two passwords do not match.');
  regError('');
  // See firebaseReady(): without the sign-in service there is nothing to
  // create the account with, and the code below would only throw at the member.
  if (!(window.fbCreateUser && window.fbAuth)) {
    setBtnLoading('regBtn', true, 'Register', 'Connecting…');
    const ready = await firebaseReady(8000, 'fbCreateUser');
    setBtnLoading('regBtn', false, 'Register');
    if (!ready) return regError('Sign-up is not available right now. Check your connection and try again.');
  }
  setBtnLoading('regBtn', true, 'Register', 'Creating your account…');
  STATE.refCode = referral;
  window._pendingRegPhone = phone;
  try {
    const email = phoneToEmail(phone);
    await window.fbCreateUser(email, pass);
    storeCredentialIfPossible(email, pass, phone);
    savedLoginSet($('regPhone').value, pass);
  }
  catch (e) {
    // Owner-reported real bug: a Firebase Auth account can exist with no
    // matching PersonalCare profile -- e.g. an earlier registration attempt whose
    // account-creation step succeeded but the network call to /register
    // never finished (closed tab, lost connection, a crash) -- the classic
    // "ghost account" this file already self-heals ON LOGIN
    // (bootFromNetwork()'s own NOT_FOUND branch). But hitting Register
    // again with that same number always failed at account-creation itself
    // (auth/email-already-in-use) and stopped right here, before that
    // self-heal ever got a chance to run -- a real dead end with no way
    // forward, exactly what was reported.
    //
    // Fixed: try signing in with exactly what was just typed. A wrong
    // password (a genuinely different person's number, or a mistyped one)
    // fails and falls through to the normal error below, unchanged. A
    // correct password succeeds -- which can only mean either a ghost
    // account of THIS same attempt (ordinary sign-in), or an account that
    // was actually already fully registered (registerCurrentUser() below
    // treats server status 'already_done' as success too, so re-registering
    // an already-complete account just lands them in the app instead of
    // erroring). window._pendingRegPhone is already set
    // above with what was just typed, so the normal snow-auth event fires
    // straight into bootFromNetwork()'s existing "just registered in this
    // tab" branch and finishes the profile with the real PIN -- no separate
    // recovery UI needed.
    if (e && e.code === 'auth/email-already-in-use') {
      const retryEmail = phoneToEmail(phone);
      try {
        const sameUid = STATE.user && STATE.user.email === retryEmail ? STATE.user.uid : null;
        await window.fbSignIn(retryEmail, pass);
        storeCredentialIfPossible(retryEmail, pass, phone);
        savedLoginSet($('regPhone').value, pass);
        if (sameUid && STATE.user && STATE.user.uid === sameUid)
          await bootFromNetwork(sameUid);
        return;
      } catch (_) { /* wrong password -- fall through to the real error */ }
    }
    // No Firebase account came out of this attempt, so what was staged for
    // finishing it means nothing. Left set, the next thing to sign in on this
    // tab -- possibly a different member logging in -- would be treated by
    // bootFromNetwork() as a registration that just happened: a needless
    // /register call, and a "Registration successful" toast on a plain login.
    window._pendingRegPhone = '';
    regError(fbErrMsg(e));
    setBtnLoading('regBtn', false, 'Register');
  }
};
// ── FORGOT PASSWORD: phone -> OTP -> new password, one screen ──
window.doLogout = function(opts){
  if (window._logoutPromise) return window._logoutPromise;
  // Signing out by hand shows the loading box until the server has really ended the session and the member is back at Login.
  const manual = !(opts && opts.auto);
  if (manual) ckLoadBegin();
  window._logoutPromise = performMemberLogout(opts).finally(() => { window._logoutPromise = null; if (manual) ckLoadEnd(); });
  return window._logoutPromise;
};
async function performMemberLogout(opts){
  // {auto:true} marks an AUTOMATIC sign-out (the idle-session timeout
  // above) rather than the member tapping Log Out themselves. Owner: "auto
  // login when Google details are put, it fails to login automatically, so
  // l have to press button, why" -- traced to this function: every logout,
  // idle-triggered or not, was permanently setting the SAME
  // personalcare_relogin_required flag that blocks Chrome's autofill-then-submit
  // convenience (see the big comment lower down) for the rest of the tab's
  // life. That is exactly right for a DELIBERATE "log me out" ("l don't
  // want to use that very account" -- the original owner quote this was
  // built for), but an idle timeout is not the member choosing to leave;
  // it is a security measure they didn't ask for, and permanently adding
  // "now also retype your password every single time for the rest of this
  // tab" on top of it is friction nobody asked for. Only an explicit call
  // sets the persistent suppression now.
  const auto = !!(opts && opts.auto);
  // Clear before asynchronous sign-out, never after a new autofill selection.
  // Keep the phone on automatic expiry so the member can retry.
  // The Login boxes keep this device's own number and password (see savedLoginFill()), after a sign-out as after an expired session.
  // Revoke the captured session without delaying the UI sign-out. The normal
  // api() epoch guard would intentionally cancel this call during logout.
  const leavingUser = window.fbAuth && window.fbAuth.currentUser;
  const serverEnded = leavingUser ? leavingUser.getIdToken().then(token => {
    // AbortSignal.timeout() does not exist on older phones: a throw here would skip the server logout and leave the token valid for hours.
    const ac = new AbortController(); setTimeout(() => ac.abort(), 5000);
    return fetch(API_BASE + '/auth/session/logout', { method:'POST', headers:{Authorization:'Bearer ' + token}, signal: ac.signal });
  }).catch(() => {}) : Promise.resolve();
  // A sign-out the member asked for waits (at most 5 seconds) for the server to end the session, so the loading box is a real wait.
  if (!auto) { try { await serverEnded; } catch (_) {} }
  _memberSession.clear();
  resetOverlayState();
  window._triedAutoSignIn = true;
  if (!auto) { try { sessionStorage.setItem('personalcare_relogin_required', '1'); } catch (_) {} }
  // Signing out always lands on Login, even when this visitor last used Sign Up.
  showAuthTab('login');
  savedLoginFill(true);
  stopLiveRefresh();
  // Defense in depth alongside the _openSheetTitle fix on the checkin
  // countdown's own tick: a sign-out that happens to land while Daily
  // Check-in is still open shouldn't leave this ticking into a signed-out
  // session either.
  if (_checkinCountdownTimer) { clearInterval(_checkinCountdownTimer); _checkinCountdownTimer = null; }
  STATE.authEpoch++;
  Object.assign(STATE, { account: null, investments: null, teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null, messages: null, fx: null, country: null, page: 'home' }); _teamMembersAt = {}; _teamMembersFailed = {};
  clearCachedState();
  // Without this, an explicit logout would immediately silently sign the
  // member right back in on the next boot via tryAutoSignIn() -- Chrome
  // still has the credential, it's just been told not to hand it back
  // without asking first.
  if (credManSupported() && navigator.credentials.preventSilentAccess) {
    try { await navigator.credentials.preventSilentAccess(); } catch (_) {}
  }
  // THE OTHER auto-login path, and the one that was actually biting. Owner:
  // "why is it that when l try to log out the app logs in automatically again
  // because the cached credentials autofills hence triggering auto login yet l
  // don't want to use that very account."
  //
  // preventSilentAccess() above only stops the Credential Management route.
  // The autofill auto-submit below is a SECOND route: landing back on the
  // login screen, Chrome refills the saved phone/password, that fires
  // onAutoFillStart, and maybeAutoSubmit() calls doLogin() -- straight back
  // into the account the member just left. `_autofillLoginTried = false` was
  // making it worse, not better: it RE-ARMED the submitter for exactly the
  // moment Chrome was about to refill.
  //
  // A deliberate sign-out disables auto-submit for the rest of the page
  // session. Nothing re-enables it, on purpose -- after saying "log me out",
  // no amount of refilling should sign anyone in without a tap. Logging back
  // into the same account still takes one tap on Login, with the fields
  // already filled.
  //
  // An AUTOMATIC (idle-timeout) sign-out skips both of these: the member
  // is still right there and did not choose to leave, so Chrome refilling
  // the fields and auto-submitting straight back in is a legitimate,
  // still-interactive re-authentication (the member still had to pick the
  // credential in Chrome's own picker), not the silent bypass this guard
  // exists to stop.
  if (!auto) {
    window._suppressAutofillLogin = true;
    window._autofillLoginTried = true;
  }
  await window.fbSignOut();
}

// ── AUTOFILL AUTO-SUBMIT (Login only) ──
// This is a SEPARATE case from tryAutoSignIn() above. That covers the one
// stored credential, zero-UI scenario; this covers what actually happens
// once Chrome has several saved logins for the site and falls back to its
// own native "Use saved password?" picker (its own bubble, not something
// this page can suppress or drive) -- picking one there fills the fields
// but fires NO input/change event at all, so there was nothing to react to
// and the member had to tap Login manually even though the values were
// already correct on screen. The :-webkit-autofill CSS trick (see the
// #loginPhone/#loginPassword rules in index.html) is the one reliable way
// to get a real DOM event out of that -- toggling a no-op animation on the
// pseudo-class fires 'animationstart', which normal typing never does.
(function(){
  let debounce = null;
  function maybeAutoSubmit(){
    // Set by doLogout(). A member who just signed out must never be signed
    // back in by Chrome refilling the fields it still has saved.
    if (window._suppressAutofillLogin) return;
    if (window._autofillLoginTried) return;
    const phone = $('loginPhone'), pass = $('loginPassword'), btn = $('loginBtn');
    if (!phone || !pass || !btn || btn.disabled) return;
    if (!cleanPhone(phone.value) || !pass.value || window._loginInProgress || window._logoutPromise) return;
    window._autofillLoginTried = true;
    window.doLogin();
  }
  ['input', 'change'].forEach(type => document.addEventListener(type, e => {
    if (e.target.id !== 'loginPhone' && e.target.id !== 'loginPassword') return;
    clearTimeout(debounce);
    // Only picker-filled fields auto-submit; ordinary typing still uses Login.
    if (!e.target.matches(':-webkit-autofill')) return;
    debounce = setTimeout(maybeAutoSubmit, 160);
  }));
  document.addEventListener('animationstart', (e) => {
    if (e.animationName !== 'onAutoFillStart') return;
    if (e.target.id !== 'loginPhone' && e.target.id !== 'loginPassword') return;
    // Chrome's picker fills both fields together but not always in the same
    // tick -- give the second field a moment to land before checking.
    clearTimeout(debounce);
    debounce = setTimeout(maybeAutoSubmit, 160);
  });
})();

// ── BOOT ──
// Owner: "it takes long to load up, l want everything to be loaded up and
// cached after spin loader, as well as the activity checker, should be
// loaded up too." Before this, boot() ran fire-and-forget from module load
// with nothing ever awaiting it -- both enterApp()'s cache-hit path and
// bootFromNetwork() dropped the loading screen with zero dependency on
// settings/products actually being ready, so the announcement dialog could
// silently no-op (STATE.settings still empty) and the activity ticker
// always did its own separate fetch-after-paint, showing a blank/loading
// strip on Home for a beat. Now the activity feed is prefetched here too,
// and every caller awaits this same promise (capped by withTimeout, see
// below) before the spinner ever comes down, so nothing pops in afterward.
// ── WHAT THE LOADING SCREEN IS ALLOWED TO WAIT FOR ──
// Owner: "l also need faster loading."
//
// MEASURED (test-boot-speed.py, against the real built app): the loader used
// to wait on about 1.3 MB of JSON, and 900 KB of it was /public/personalcare-images
// -- SEVEN admin-uploaded images, base64'd inside one reply. Of those seven,
// exactly two can appear on the first screen (Home's spin banner and the
// profile GIF); the rest belong to screens nobody has opened yet -- the
// Download backdrop, the manual-payment logos, the announcement picture, the
// Referral banner, the Account logo, the two sign-in backdrops.
//
// So the three heavy replies are fired at the same instant as everything
// else -- they are NOT delayed, and nothing is fetched lazily later -- but
// the app stops BLOCKING on them. They land underneath and repaint what is
// on screen.
//
// _artPromise is that work, exposed so the one thing that genuinely needs a
// picture before it appears (the announcement dialog) can wait for it
// instead of opening blank.
// The loading screen stays for at least LOADER_MIN_MS from the moment the page began (owner: "let it take
// about 3 seconds, then open the page"). Everything that used to hide it immediately goes through here; the
// app is built underneath while it waits, and the pictures start loading straight away.
var LOADER_MIN_MS = 2500, _ldTimer = null, _ldOutTimer = null;
function hideLoadingScreen(){
  const ls = $('loadingScreen'); if (!ls) return;
  try { startArtwork(); } catch (_) {}
  const began = Number(window._personalcareLoaderStart) || 0;
  const minMs = typeof window._personalcareLoaderMinMs === 'number' ? window._personalcareLoaderMinMs : LOADER_MIN_MS;
  const wait = began ? Math.max(0, minMs - (Date.now() - began)) : 0;
  if (_ldTimer) { clearTimeout(_ldTimer); _ldTimer = null; }
  const done = () => {
    try { if (typeof window._ckLoaderDone === 'function') window._ckLoaderDone(); } catch (_) {}
    // The loading screen fades away instead of vanishing.
    window._ldEverHidden = true;
    ls.classList.add('ld-out');
    if (_ldOutTimer) clearTimeout(_ldOutTimer);
    _ldOutTimer = setTimeout(() => { _ldOutTimer = null; ls.style.display = 'none'; ls.classList.remove('ld-out'); }, 300);
  };
  // The start-up video (the loading screen's background, if there is one) is let finish first: wait while it is still starting (at most 2.6 s) or still playing (at most 8 s).
  const gate = () => {
    _ldTimer = null;
    const vs = window._ldVid, left = !vs ? 0 : vs.state === 'pending' ? 250 : vs.state === 'playing' ? Math.max(0, (vs.endsAt || 0) - Date.now()) : 0;
    if (left > 0) { _ldTimer = setTimeout(gate, Math.min(left, 250)); return; }
    done();
  };
  if (!wait) { gate(); return; }
  _ldTimer = setTimeout(gate, wait);
}
function showLoadingScreen(){
  if (_ldTimer) { clearTimeout(_ldTimer); _ldTimer = null; }
  if (_ldOutTimer) { clearTimeout(_ldOutTimer); _ldOutTimer = null; }
  $('loadingScreen').classList.remove('ld-out');
  // The start-up video plays only once, at launch. The app asks for the loading screen again about two seconds into a signed-in start (right after the
  // sign-in answer): that is still the LAUNCH screen and must keep the video. Only a loading screen shown after it has once been taken down is the ordinary one.
  { const vs = window._ldVid; if (window._ldEverHidden || !vs || !(vs.state === 'pending' || vs.state === 'playing' || vs.state === 'ended')) $('loadingScreen').classList.remove('has-video', 'vid-on', 'vid-done'); }
  $('loadingScreen').style.display = 'flex';
}
// A page's blocks (cards, tabs, lists, rows) fade in and rise about 22 px one after another, the way the owner's recording shows.
// Only a change of tab, or opening a full page, plays it; the quiet refreshes that repaint the same page never replay it.
function ckStagger(root){
  let n = 0;
  Array.from(root.children).forEach(k => {
    if (k.classList.contains('ck-hd') || k.tagName === 'HEADER') return;
    const kids = k.classList && (k.classList.contains('ck-sub') || k.classList.contains('v-page') || k.classList.contains('ck-pw') || k.classList.contains('ck-wd') || k.classList.contains('ck-dep') || k.classList.contains('ck-inc') || k.classList.contains('ck-bind') || k.classList.contains('wh-wrap')) ? Array.from(k.children) : [k];
    kids.forEach(x => {
      if (x.classList.contains('ck-hd') || x.tagName === 'HEADER') return;
      x.classList.remove('ck-rise'); x.style.animationDelay = Math.min(n, 6) * 80 + 'ms'; void x.offsetWidth; x.classList.add('ck-rise'); n++;
    });
  });
}
(function(){
  if (!window.MutationObserver) return;
  const host = document.getElementById('pageHost'), body = document.getElementById('sheetBody');
  let lastPage = null, lastSeq = -1, lastShell = false;
  // A page that has to read from the database first opens as its header alone (.ck-shell); the finished page then rises ONCE.
  // A page replacing a finished page (a quiet refresh) never plays it again.
  if (host) new MutationObserver(() => {
    const shell = !!host.querySelector('.ck-shell');
    if (STATE.page !== lastPage) { lastPage = STATE.page; lastShell = shell; ckStagger(host); return; }
    if (lastShell && !shell) ckStagger(host);
    lastShell = shell;
  }).observe(host, { childList: true });
  if (body) new MutationObserver(() => {
    if (window._sheetSeq === lastSeq) return;
    lastSeq = window._sheetSeq; ckStagger(body);
  }).observe(body, { childList: true });
})();
var _artPromise = null, _artLanded = false, _annWaiting = false;
function startArtwork(){
  if (_artPromise) return _artPromise;
  _artPromise = Promise.all([ api('/public/announcement-image'), api('/public/personalcare-images') ])
    .then(([ai, ci]) => { applyBootArtwork(ai, ci); })
    .catch(() => {})
    .then(() => { _artLanded = true; });
  return _artPromise;
}
// Start the pictures the moment the loading screen comes down, wherever that
// happens (a signed-in app, the login screen, an error), instead of at 14 call sites.
(function(){
  const ls = document.getElementById('loadingScreen');
  if (!ls || !window.MutationObserver) return;
  new MutationObserver(() => { if (ls.style.display === 'none') startArtwork(); }).observe(ls, { attributes: true, attributeFilter: ['style'] });
})();
async function boot(){
  // Fired together so Home receives its first activity rows before it paints.
  // The server caches completed activity; this is deliberately not generated
  // client-side so the ticker never invents financial events.
  const pSettings = api('/public/settings'), pProducts = api('/public/products');
  const pBanner = api('/public/banner');
  // The pictures (several megabytes of base64) are fetched only once the
  // loading screen has gone, so they never compete with the account request
  // for a slow mobile connection (see startArtwork()).
  setTimeout(startArtwork, 8000);
  // Only the settings are waited for. The asset list and the Home banner carry
  // pictures (megabytes of base64) and used to hold the loading screen until
  // they had fully downloaded; they now land underneath the app and repaint
  // the pages that show them.
  const s = await pSettings;
  pProducts.then(p => {
    STATE.products = p.status === 'success' ? p.products : (STATE.products || []);
    repaintAfterBootData();
  }).catch(() => {});
  pBanner.then(b => {
    STATE.homeBanner = (b.status === 'success' && b.image) ? b.image : null;
    repaintAfterBootData();
  }).catch(() => {});
  STATE.settings = s.status === 'success' ? s.settings : {};
  // The region that owns this hostname, so the landing screen, Sign Up and
  // the product list already read in the right currency before anybody has
  // signed in. Replaced by the MEMBER's own region the moment /account
  // lands -- see enterApp().
  // regionCount lives on STATE itself, NOT inside STATE.settings: that
  // object is exactly what the server sent, and writing into it threw
  // outright on a reply whose `settings` key was missing (caught by
  // test-cache-quota.py's own fixture, which sends one) -- taking the whole
  // boot down over a number used only to word a login error.
  // regionCount BEFORE applyRegion: applyRegion repaints the sign-in
  // screen's country line, and that line only appears when more than one
  // country exists -- set the other way round it paints with the count still
  // undefined and the line stays hidden on the very load that needed it.
  if (s.status === 'success') { applyRegion(); }
  // The name has just arrived; paint it into the static markup and the tab
  // title. Three call sites in all -- here, the auth-screen prefetch, and the
  // cached instant-boot path -- because each is a way STATE.settings gets
  // filled, and whichever one wins the race has to be the one that applies it.
  applyBrandName();
  applyInnerBackgroundSettings();
  applyNumberFont();
}
// Home and Income show the asset list and the banner; repaint whichever is
// on screen when either lands after the app has opened.
function repaintAfterBootData(){
  try {
    if (!$('app') || $('app').style.display === 'none') return;
    if (STATE.page === 'home') paintHome();
    else if (STATE.page === 'assets') paintAssets();
  } catch (_) {}
}
// Everything the first screen does not need. Called when the three heavy
// replies land -- which may be before or after the app becomes visible, so
// it repaints whatever is currently on screen rather than assuming.
function applyBootArtwork(ai, ci){
  // `ai` = the announcement picture; `ci` = the other admin images.
  STATE.announcementImage = (ai && ai.status === 'success' && ai.image) ? ai.image : null;
  STATE.brandLogo = (ci.status === 'success' && ci.logo) ? ci.logo : null;
  STATE.profileLogo = (ci.status === 'success' && ci.profilelogo) ? ci.profilelogo : null;
  STATE.teamHero = (ci.status === 'success' && ci.teamhero) ? ci.teamhero : null;
  STATE.shareHero = (ci.status === 'success' && ci.sharehero) ? ci.sharehero : null;
  STATE.spinHero = (ci.status === 'success' && ci.spinhero) ? ci.spinhero : null;
  STATE.myHero = (ci.status === 'success' && ci.myhero) ? ci.myhero : null;
  STATE.rulesHero = (ci.status === 'success' && ci.ruleshero) ? ci.ruleshero : null;
  STATE.avatarImg = (ci.status === 'success' && ci.avatar) ? ci.avatar : null;
  STATE.recThumb = (ci.status === 'success' && ci.recthumb) ? ci.recthumb : null;
  syncBrandLogoImages();
  // Home's banner carousel, slides 2 and 3 (slide 1 is STATE.homeBanner,
  // fetched separately above -- it predates the carousel). Filtered to
  // whichever are actually set, so 1 or 2 slides render fine too, not only 3.
  STATE.homeSlides2n3 = [
    (ci.status === 'success' && ci.banner2) ? ci.banner2 : null,
  ].filter(Boolean);
  // Optional admin-managed artwork behind the Daily Check-in sheet.
  STATE.checkinBanner = (ci.status === 'success' && ci.checkinbanner) ? ci.checkinbanner : null;
  // The Login / Sign Up backdrop (single full-bleed photo -- see
  // applyAuthBackgrounds()'s own comment on why there is only one now).
  STATE.authHeroImage = (ci.status === 'success' && ci.authhero) ? ci.authhero : null;
  applyAuthTagline();
  applyAuthBackgrounds();
  // Repaint Home for the banner and animated profile artwork. The brand-logo
  // nodes are patched in place above; other art consumers render on open.
  try {
    if ($('app') && $('app').style.display !== 'none') {
      if (STATE.page === 'home') paintHome();
      else if (STATE.page === 'share') paintShare();
      else if (STATE.page === 'account') paintAccount();
      else if (STATE.page === 'network') paintNetwork();
    }
  } catch (_) {}
}
// The brand logo is fetched with the other large artwork in the background,
// so Auth, Home, or Account may already be visible when it arrives. Patch the
// image elements in place instead of rebuilding a page just for its logo.
function syncBrandLogoImages(){
  const logo = STATE.brandLogo || '';
  const home = document.getElementById('homeBrandLogo');
  if (home) {
    if (logo) {
      if (home.getAttribute('src') !== logo) home.src = logo;
      home.style.display = 'block';
    } else {
      home.removeAttribute('src');
      home.style.display = 'none';
    }
  }
  const account = document.getElementById('accountBrandLogo');
  const fallback = document.getElementById('accountBrandFallback');
  if (account) {
    if (logo) {
      if (account.getAttribute('src') !== logo) account.src = logo;
      account.style.display = 'block';
      if (fallback) fallback.style.display = 'none';
    } else {
      account.removeAttribute('src');
      account.style.display = 'none';
      if (fallback) fallback.style.display = 'flex';
    }
  }
  document.querySelectorAll('[data-auth-brand-logo]').forEach(img => {
    const fallback = document.getElementById(img.getAttribute('data-auth-fallback'));
    if (logo) {
      if (img.getAttribute('src') !== logo) img.src = logo;
      img.style.display = 'block';
      if (fallback) fallback.style.display = 'none';
    } else {
      img.removeAttribute('src');
      img.style.display = 'none';
      if (fallback) fallback.style.display = 'flex';
    }
  });
}
function applyNumberFont(){
  // Defaults to the app's own face, not the old serif. This line was the
  // real reason the calligraphy numbers survived the CSS change: the CSS
  // fallback never gets a chance because --number-font is always set from
  // here, and it hard-coded 'Bodoni Moda' whenever the setting was absent.
  const name = (STATE.settings && STATE.settings.numberFont) || 'System default';
  // Falls back to the app's own body face, not the old serif -- owner asked
  // for the calligraphy numbers gone, so an unset or unrecognised setting
  // must not quietly bring them back.
  const stack = NUMBER_FONT_STACKS[name] || NUMBER_FONT_STACKS['System default'];
  document.documentElement.style.setProperty('--number-font', stack);
}
// Admin's "App tagline (shown under the logo)" Settings field has existed
// since before this app had a frontend to read it -- #authTagline is only
// ever visible on the pre-login auth screen, so this only needs a call from
// boot() itself (which runs once at module load, independent of auth state).
// Owner: "make when l can put background image on those screens of login tab
// and registration tab, make when l can set their opusity and blur."
//
// Written as CSS custom properties on :root rather than inline styles on the
// two elements, because the auth screen is static markup in index.html that
// this module never re-renders -- so there is nothing to re-apply them to
// after a repaint, and the values survive whatever the screen does.
//
// Opacity is stored as a percent (0-100) so the admin panel takes a whole
// number like every other field; it is divided here, once.
// The start-up loading screen picture's opacity and blur follow the settings too (and are remembered for the next launch's first frame).
function applyLoaderFx(){
  const s = STATE.settings || {};
  if (typeof window._personalcareLoaderFx === 'function' && s.loaderBgOpacity != null && s.loaderBgBlur != null) window._personalcareLoaderFx(s.loaderBgOpacity, s.loaderBgBlur);
}
function applyAuthBackgrounds(){
  const s = STATE.settings || {};
  applyLoaderFx();
  const root = document.documentElement;
  function set(prefix, image, opacityPct, blurPx){
    // url() is built here, so an unset slot yields `none` and the section
    // falls back to the brand gradient (hero) or plain white (card).
    // The quotes matter: a data URL is fine unquoted, but a filename with a
    // bracket or a space would break the declaration silently.
    // Each value is written only when it really changed: re-writing the same custom property restyles the whole page, and the picture
    // (a large data address) must never be re-resolved when nothing about it changed.
    const put = (name, val) => { window._authVars = window._authVars || {}; if (window._authVars[name] === val) return; window._authVars[name] = val; root.style.setProperty(name, val); };
    put('--auth-' + prefix + '-img',
      image ? 'url("' + String(image).replace(/"/g, '\\"') + '")' : 'none');
    const op = Number(opacityPct);
    put('--auth-' + prefix + '-op',
      String(Number.isFinite(op) ? Math.min(100, Math.max(0, op)) / 100 : 1));
    const bl = Number(blurPx);
    put('--auth-' + prefix + '-blur',
      (Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0) + 'px');
    // A blur of 0 means no filter at all (a 0px blur still makes the browser keep a filter layer for the picture).
    if (prefix === 'hero') put('--auth-hero-filter', Number.isFinite(bl) && bl > 0 ? 'blur(' + Math.min(40, bl) + 'px)' : 'none');
  }
  set('hero', STATE.authHeroImage, s.authHeroOpacity, s.authHeroBlur);
  { const mo = Number(s.myHeroOpacity), mb = Number(s.myHeroBlur);
    root.style.setProperty('--ck-me-op', String(Number.isFinite(mo) ? Math.min(100, Math.max(0, mo)) / 100 : 1));
    root.style.setProperty('--ck-me-blur', (Number.isFinite(mb) ? Math.min(40, Math.max(0, mb)) : 6) + 'px'); }
  const cardOpacity = Number(s.authCardOpacity);
  const cardBlur = Number(s.authCardBlur);
  root.style.setProperty('--auth-card-opacity',
    String(Number.isFinite(cardOpacity) ? Math.min(100, Math.max(0, cardOpacity)) / 100 : .78));
  root.style.setProperty('--auth-card-blur',
    (Number.isFinite(cardBlur) ? Math.min(40, Math.max(0, cardBlur)) : 18) + 'px');
  // The bottom-of-the-banner fade (.auth-hero::after) is switched on only
  // when there is a banner to fade. Owner: "there should be like whites or
  // color bleeding into the image of banner uploaded from admin panel." With
  // no upload the hero is the plain brand gradient, and fading that to white
  // would restyle a screen he has already signed off on, so the class -- not
  // the CSS -- is what decides.
  const hero = $('authHero');
  if (hero) hero.classList.toggle('has-bg', !!STATE.authHeroImage);
}
function applyInnerBackgroundSettings(){
  const s = STATE.settings || {};
  const root = document.documentElement;
  const op = Number(s.innerBgOpacity);
  const bl = Number(s.innerBgBlur);
  root.style.setProperty('--inner-bg-opacity', String(Number.isFinite(op) ? Math.min(100, Math.max(0, op)) / 100 : 1));
  root.style.setProperty('--inner-bg-blur', (Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0) + 'px');
}
function applyAuthTagline(){
  const el = $('authTagline');
  if (!el) return;
  const tag = (STATE.settings && STATE.settings.brandTagline) || '';
  el.textContent = tag;
  el.style.display = tag ? '' : 'none';
}
// Bounds how long the loading screen will wait on boot() -- a slow/stuck
// settings call must never strand a member on the spinner
// forever; past this cap the app proceeds with whatever boot() has (or
// hasn't) filled in yet, same as before this change.
// The settings may be waited for at several points of a start-up (the opening gate, then entering the app). They share ONE budget measured
// from the moment the page began, so a slow connection waits for them once, not once per step.
function waitForBootSettings(ms){
  const began = Number(window._personalcareLoaderStart) || Date.now();
  return withTimeout(_bootPromise, Math.max(300, (ms || 6000) - (Date.now() - began)));
}
function withTimeout(promise, ms){
  return Promise.race([ promise, new Promise(resolve => setTimeout(resolve, ms)) ]);
}
function captureReferralFromUrl(){
  try {
    // Referral links are now shared as ".../#pages/register/?ref=CODE"
    // (Round 116) -- everything after "#" is the URL fragment, which
    // browsers never send to the server and never populate
    // location.search with, so that form's ref code has to be pulled out
    // of location.hash by hand. The original plain ".../?ref=CODE" query
    // string (checked first, since it's the cheaper/more common case) still
    // works too, so a link shared before this round keeps working exactly
    // as it always has.
    const search = new URLSearchParams(location.search);
    // The CURRENT shared form: <origin>/h5/#/pages/login/reset?inviteCode=CODE (the code sits after the "#", so it is read from the hash).
    let ref = search.get('inviteCode') || search.get('ref');
    if (!ref && location.hash) {
      const qIdx = location.hash.indexOf('?');
      if (qIdx !== -1) { const hp = new URLSearchParams(location.hash.slice(qIdx + 1)); ref = hp.get('inviteCode') || hp.get('ref'); }
    }
    // <origin>/refCode=<code>, read straight off the path. Checked after the
    // two forms above only because they're cheaper to test, not because
    // either older form is the fallback -- every one of them is kept working
    // on purpose: links already sent to real people are out of our hands and
    // must not start failing.
    if (!ref) {
      const m = /\/refCode=([^/?#]+)/.exec(location.pathname);
      if (m) { try { ref = decodeURIComponent(m[1]); } catch (_) { ref = m[1]; } }
    }
    // The CURRENT shared form (owner: "l wanted my link to look like
    // .../share.html?v=<timestamp>&code=<code>") -- share.html is a literal
    // copy of this same file (see build-core.js), so it boots the exact same
    // app and reaches this same function; only the query param name differs
    // from the original ".../?ref=" form above. `v` is never read here --
    // it exists purely so every generated link is unique (see paintNetwork()'s
    // own comment on why).
    if (!ref) ref = search.get('code');
    if (!ref) return;
    // Codes are capital letters and digits (58E6BX); the server reads them without regard to case, so older lower-case links still match.
    ref = String(ref).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
    if (!ref) return;
    STATE.refCode = ref;
    $('regReferral').value = ref;
    showAuthTab('register');
    applyReferralCountry(ref, true);   // the sharer's country becomes the default on this screen
  } catch (_) {}
}
// Pulls the public settings while the member is still on the auth screen,
// purely so the Sign Up form can tell the truth about the referral field.
// Failure is silent and simply leaves the field required -- the server is
// the real gate either way.
async function loadAuthSettings(){
  try {
    const s = await api('/public/settings');
    if (s && s.status === 'success') { STATE.settings = s.settings || {}; applyRegion(); applyBrandName(); }
  } catch (_) {}
  updateReferralFieldHint();
}
// Registration just drops its OTP step when the toggle is off (a brand-new
// account has no existing identity to protect) -- see doRegister()'s own
// branch. Saving a payout account is also unchanged apart from the code step
// disappearing -- see submitWallet(). Forgot Password is the exception: it
// hands an existing account to whoever asks, so it keeps requesting a code
// whatever the toggle says.
// Says out loud whether the box must be filled, instead of leaving members
// to discover it by being rejected. Runs whenever the auth screen paints.
function updateReferralFieldHint(){
  const input = $('regReferral');
  if (input) input.placeholder = 'Enter Invitation Code';
}

// Owner: "let's establish a timer ie like saying snow opening in
// 23:59:34... so it will be after the start up loader, make when l can
// activate it or disable it, just near maintenance mode." A pre-launch
// gate, admin-toggleable in Settings right next to Maintenance mode --
// server.js's own MAINTENANCE GATE middleware enforces the same block on
// the actual money/account routes so this can't be routed around by hitting
// the API directly; this is the client-side countdown screen shown instead
// of the login/app while it's active.
function isOpeningGateActive(){
  const s = STATE.settings;
  return !!(s && s.openingCountdownEnabled && Number(s.openingCountdownAt) > ckNow());
}
function formatOpeningCountdown(ms){
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const sec = totalSec % 60;
  const pad = n => String(n).padStart(2, '0');
  return (days > 0 ? days + 'd ' : '') + `${pad(h)}:${pad(m)}:${pad(sec)}`;
}
var _openingGateTimer = null;
function startOpeningGateCountdown(targetMs){
  if (_openingGateTimer) clearInterval(_openingGateTimer);
  const tick = () => {
    const remaining = targetMs - ckNow();
    const el = $('openingGateCountdown');
    if (el) el.textContent = formatOpeningCountdown(remaining);
    if (remaining <= 0) {
      clearInterval(_openingGateTimer); _openingGateTimer = null;
      // Target reached -- reload into a genuinely fresh boot rather than
      // trying to splice this handler into the normal auto-sign-in/login/
      // enter-app flow inline; every ordinary path (including a
      // still-active gate if the admin pushed the time back out in the
      // meantime) then runs exactly as it would on any real visit.
      location.reload();
    }
  };
  tick();
  _openingGateTimer = setInterval(tick, 1000);
}
// Checked at the very top of the snow-auth handler, before auto sign-in,
// the login screen, or entering the app -- STATE.settings is normally
// already populated by the time snow-auth first fires (boot()'s own
// /public/settings call started at module load, independent of auth
// state), so this resolves instantly in the ordinary case; the
// withTimeout() fallback only matters on a genuinely first-ever, slow-
// network boot, same "don't block the common case for a rare edge case"
// reasoning Round 63 already established for the announcement dialog.
// ── MAINTENANCE ──
// While the admin has Maintenance mode on, a visitor sees the animated maintenance screen instead of the app (also a member who is already inside
// when it is switched on: the server then answers MAINTENANCE and the screen replaces the app). It looks again every 20 seconds, with a real
// read of the public settings, and the app opens by itself once maintenance is switched off.
var _maintTimer = null;
function ckMaintenanceOn(){ return !!(STATE.settings && STATE.settings.maintenanceMode); }
// "30 minutes", "1 hour", "1 hour 30 minutes": the wait the admin set, in words.
function maintenanceWait(min){
  const m = Math.max(1, Math.round(Number(min) || 30)), h = Math.floor(m / 60), r = m % 60;
  const u = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  return h ? u(h, 'hour') + (r ? ' ' + u(r, 'minute') : '') : u(m, 'minute');
}
function showMaintenanceScreen(){
  const el = $('maintScreen'); if (!el) return;
  $('maintMsg').textContent = 'We are upgrading our system. Please try again in ' + maintenanceWait(STATE.settings && STATE.settings.maintenanceMinutes) + '.';
  try { hideLoadingScreen(); } catch (_) {}
  ['authScreen', 'app', 'openingGate'].forEach(id => { const x = $(id); if (x) x.style.display = 'none'; });
  el.style.display = 'flex';
  if (_maintTimer) return;
  _maintTimer = setInterval(async () => {
    let r; try { r = await api('/public/settings'); } catch (_) { return; }
    if (r && r.status === 'success' && r.settings && !r.settings.maintenanceMode) { clearInterval(_maintTimer); _maintTimer = null; location.reload(); }
  }, 20000);
}
async function maybeShowOpeningGate(){
  if (!STATE.settings) await waitForBootSettings(6000);
  if (ckMaintenanceOn()) { showMaintenanceScreen(); return true; }
  if (!isOpeningGateActive()) return false;
  hideLoadingScreen();
  $('authScreen').style.display = 'none';
  $('app').style.display = 'none';
  $('openingGate').style.display = 'flex';
  startOpeningGateCountdown(Number(STATE.settings.openingCountdownAt));
  return true;
}

// ── AUTH STATE HANDLER ──
var _memberAuthTask = null, _memberAuthTaskUser = null;
function handleMemberAuth(user){
  if (_memberAuthTask && _memberAuthTaskUser === user) return _memberAuthTask;
  _memberAuthTaskUser = user;
  const task = processMemberAuth(user);
  _memberAuthTask = task;
  task.finally(() => { if (_memberAuthTask === task) _memberAuthTask = null; }).catch(() => {});
  return task;
}
function onMemberAuth(user){
  handleMemberAuth(user).catch(() => {
    notify('Could not open your account. Please try logging in again.');
    hideLoadingScreen();
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Login');
  });
}
window.addEventListener('snow-auth', ev => onMemberAuth(ev.detail));
// The sign-in script announces who is signed in (or nobody) once, as soon as the page is parsed. This code is unpacked a little
// later, and on a slow or busy phone it can be MORE than a little later: then that announcement happened before anyone was listening
// and nothing ever took the loading screen down. If it already fired, take it from the sign-in script directly.
if (window._personalcareAuthFired && window.fbAuth) onMemberAuth(window.fbAuth.currentUser);
async function processMemberAuth(user){
  // Ignore repeated notifications only after the account is actually open.
  // Failed account setup must remain retryable for the same Firebase uid.
  if (user && STATE.user && user.uid === STATE.user.uid && STATE.account && $('app').style.display !== 'none') return;
  // Also bump here (not just doLogout()) -- this is what actually fires when
  // a DIFFERENT user logs in right after, and it's the guard that matters if
  // Firebase's own token expiry/refresh ever drops us out without doLogout()
  // having run first.
  STATE.authEpoch++;
  STATE.user = user;
  if (user) {
    try {
      const token = await user.getIdTokenResult();
      if (STATE.user !== user) return;
      const started = Number(token.claims.auth_time) * 1000;
      if (!_memberSession.begin(user.uid + ':' + started, started, false)) return;
      try { sessionStorage.removeItem('personalcare_relogin_required'); } catch (_) {}
    } catch (_) {
      notify('Could not verify your login session. Please try again.');
      await window.doLogout({ auto: true }); return;
    }
  } else { _memberSession.clear(); clearCachedState(); }
  if (await maybeShowOpeningGate()) return;
  if (STATE.user !== user) return;
  if (!user) {
    window._pendingLoginSuccess = false;
    // Only worth trying once, on the very first "nobody's signed in" we see
    // this page load (a real boot) -- not after an in-session doLogout(),
    // which already called preventSilentAccess() specifically so this
    // wouldn't immediately hand the same member right back in.
    // Returning to login never silently reuses a stored password.
    window._triedAutoSignIn = true;
    hideLoadingScreen();
    $('app').style.display = 'none';
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Login');
    setBtnLoading('regBtn', false, 'Register');
    savedLoginFill(false);   // this device's last member: the number and password are already in the boxes
    // Sign Up needs to know whether a referral code is required BEFORE
    // anyone submits, and boot() (which normally loads settings) only runs
    // after sign-in. Without this the screen would fall back to "required"
    // and the very first account could never be created.
    loadAuthSettings();
    return;
  }
  $('authScreen').style.display = 'none';
  showLoadingScreen();
  await enterApp();
}
// Real feature: a returning member used to sit through the loading screen
// on EVERY app open, even though nothing about their account usually
// changed since last time. Owner (relaying a friend's advice on instant-
// loading sites): "it loads basic ui features as backend loads user data
// through api... no delays." The app already does this cache-first pattern
// per-sheet (Withdraw, Records); this extends it to the
// boot sequence itself using a small persisted snapshot (localStorage
// survives a full page reload, unlike STATE, which doesn't) -- a RETURNING
// visit paints instantly from last-known data with zero network wait, then
// quietly refreshes in the background. A first-ever login on a device has
// nothing to paint from yet, so it still goes through the one real,
// unavoidable network round trip (bootFromNetwork, unchanged from before).
var CACHED_STATE_KEY = 'snow_state_cache';
try { localStorage.removeItem(CACHED_STATE_KEY); } catch (_) {}
function loadCachedState(uid){
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(CACHED_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Never trust a snapshot saved for a DIFFERENT account -- a shared
    // device switching users must never paint one member's cached balance
    // into another's session, same reasoning as STATE.authEpoch's own
    // cross-session guard.
    if (!parsed || parsed.uid !== uid) return null;
    return parsed;
  } catch (_) { return null; }
}
// Product photos are stored as data: URLs inside STATE.products, and at the
// 1200x900 frame the admin now saves them at, twelve of them is a few
// megabytes on its own -- enough to blow localStorage's ~5 MB quota. The
// setItem below is in a try/catch, so that failure is SILENT: the snapshot
// simply stops being written and every boot goes back to a cold network
// wait, with nothing on screen to say why. So build the snapshot once, and
// if it will not fit, save it again with the image bytes stripped out --
// everything else here (balance, plans, team, transactions, minimums) is
// what the instant-boot path actually paints, and the photos refill from
// the live /products fetch a moment later behind the skeleton cards.
function _cachedStateBlob(uid, withImages){
  const products = withImages ? STATE.products
    : (STATE.products || []).map(p => Object.assign({}, p, { image: '' }));
  return JSON.stringify({
    uid, account: STATE.account, investments: STATE.investments, teamStats: STATE.teamStats,
    bankAccounts: STATE.bankAccounts, transactions: STATE.transactions, transactionsTruncated: STATE.transactionsTruncated,
    products, settings: STATE.settings,
  });
}
function saveCachedState(uid){
  try {
    sessionStorage.setItem(CACHED_STATE_KEY, _cachedStateBlob(uid, true));
    return;
  } catch (_) {
    try { sessionStorage.setItem(CACHED_STATE_KEY, _cachedStateBlob(uid, false)); } catch (_2) {}
    return;
  }
}
function clearCachedState(){
  try { sessionStorage.removeItem(CACHED_STATE_KEY); } catch (_) {}
}
async function enterApp(){
  // Belt-and-suspenders alongside the isScrollLockOverlayOpen() fix above:
  // a fresh app entry (a login, or a resumed session on page load) can
  // never legitimately have a real overlay open yet, so there is nothing
  // to lose by unconditionally clearing any scroll lock a PREVIOUS
  // session's SPA-level logout left stuck (the exact "freezes, no
  // scrolling" report this round root-caused).
  unlockBodyScroll();
  // Fire-and-forget, both branches below: a card deposit the member never
  // returned to the app to see resolved (they closed the tab, lost signal,
  // whatever) picks back up here on the NEXT open, however long that is.
  resumePendingCardDeposit();
  const uid = STATE.user && STATE.user.uid;
  const cached = loadCachedState(uid);
  if (!cached) return bootFromNetwork(uid);
  STATE.account = cached.account; STATE.investments = cached.investments;
  STATE.teamStats = cached.teamStats; STATE.bankAccounts = cached.bankAccounts;
  STATE.transactions = cached.transactions; STATE.transactionsTruncated = !!cached.transactionsTruncated;
  // subagent-audit-caught: products/settings used to never be part of this
  // cache-hit restore, so My Products showed "0 plans" and Deposit/
  // Withdraw's min-amount hints showed "UGX 0" until boot()'s own live
  // fetch happened to land. `||` prefers boot() if it already won the race
  // by this point (STATE.products/settings default to null until it
  // resolves) -- never overwrite genuinely fresh live data with the
  // possibly-stale cached copy, only fill the gap while waiting for it.
  STATE.products = STATE.products || cached.products;
  STATE.settings = STATE.settings || cached.settings;
  applyBrandName();
  // subagent-audit-caught real regression: Round 57 added a wait on
  // _bootPromise right here to stop the announcement dialog/activity
  // ticker popping in after the spinner -- but THIS is the cache-hit
  // "instant boot" path, which has no spinner to gate in the first place
  // (Round 46 built it specifically so a returning visit paints with zero
  // network wait). Making it block here reintroduced the exact "takes long
  // to load" complaint for the common case (a returning member) instead of
  // fixing it. The wait now happens narrowly in showPage()'s 'home' branch,
  // just before maybeShowAnnouncement() -- gates only the announcement's
  // own appearance, not this instant paint.
  hideLoadingScreen();
  $('app').style.display = '';
  showPage(STATE.page || 'home');
  maybeAnnounceOnEntry();
  window._pendingLoginSuccess = false;   // signing in says nothing: the Home page simply opens
  ckAuthBoxEnd();
  refreshAppDataInBackground(uid);
}
// Shared by both bootFromNetwork() branches below -- retries /register,
// which self-heals a missing profile doc and is a safe no-op if already
// done. A typo'd referral code (now that it's a hand-editable box, not just
// a silent value from ?ref=) must NOT sign the member back out -- their
// Firebase auth account already exists at this point with no profile doc
// yet, so a sign-out here would strand them: retrying register later hits
// "email already in use" and they're locked out for good (the exact
// ghost-account trap Round-something-earlier already fixed once). Retry
// once with the referral dropped instead; everything else (PIN, welcome
// bonus) still goes through.
async function registerCurrentUser(phone){
  let reg = await post('/register', { referralCode: STATE.refCode || '', phone: phone || '' });
  // The referral code is optional: a code that does not exist is dropped and sign-up carries on without an upline.
  if (reg.status === 'error' && reg.code === 'BAD_REFERRAL' && STATE.refCode) {
    notify(reg.message || t('That referral code is invalid. Continuing without it.'));
    STATE.refCode = '';
    reg = await post('/register', { referralCode: '', phone: phone || '' });
  }
  return reg;
}
// A member signed in to an account whose sign-up never finished (the Firebase
// account exists but the profile was never completed -- classically a mistyped
// referral code, or the app closing mid-sign-up). Login cannot finish it: with
// OTP on it needs a fresh verified code, and the referral code has to be
// right. Before, they were left on the Log In screen with "Please verify your
// phone number first." and no way to tell what to do. Now: say what happened,
// sign them out cleanly, and open Sign Up with their number already filled in.
// Re-submitting it takes doRegister()'s existing "email already in use" path,
// which signs in and finishes this same registration.
var SIGNUP_UNFINISHED_CODES = ['BAD_REFERRAL', 'BAD_REFERRAL_REGION'];
async function abandonUnfinishedSignup(reg){
  hideLoadingScreen();
  if (SIGNUP_UNFINISHED_CODES.indexOf(reg.code) === -1) {
    notify(reg.message || 'Could not complete registration');
    $('authScreen').style.display = '';
    setBtnLoading('regBtn', false, 'Register');
    return;
  }
  const local = localDigits(String((STATE.user && STATE.user.email) || '').split('@')[0]);
  window._pendingLoginSuccess = false;
  await window.fbSignOut();
  $('authScreen').style.display = '';
  showAuthTab('register');
  if (local && $('regPhone')) $('regPhone').value = '0' + local;
  if ($('regReferral') && STATE.refCode) $('regReferral').value = STATE.refCode;
  setBtnLoading('regBtn', false, 'Register');
  notify((reg.message || 'Your sign-up was not finished.') + ' Complete your sign-up below.');
}
async function bootFromNetwork(uid){
  // _pendingRegPhone identifies a signup started in this tab; it works
  // without an OTP ticket.
  const signupFlow = !!window._pendingRegPhone;
  let r;
  // subagent-audit-caught: a brand-new registration always paid for a
  // GUARANTEED-to-fail /account call first (the profile doc genuinely
  // doesn't exist yet the instant after Firebase account creation), THEN
  // /register, THEN a second /account -- three sequential network round
  // trips before the real prefetch even started, on every single signup --
  // owner: "the startup loader should load all data, and should be fast...
  // no taking long." doRegister() sets _pendingRegPhone
  // right before creating the Firebase account, so their presence here
  // reliably means this boot is for a registration that JUST happened in
  // THIS tab -- skip straight to /register instead of wasting a call
  // already known to fail. Captured into locals and cleared immediately so
  // a later re-login in the same tab session (no page reload) never
  // wrongly takes this shortcut again.
  if (window._pendingRegPhone) {
    const phone = window._pendingRegPhone;
    const reg = await registerCurrentUser(phone);
    // The session changed while /register was in flight (a second sign-in
    // event for the same account, or a logout): whatever replaced it owns the
    // screen now. Treating this as a failure would sign the member out of the
    // very session that is opening.
    if (reg.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (reg.status !== 'success' && reg.status !== 'already_done') {
      hideLoadingScreen();
      notify(reg.message || 'Could not complete registration');
      $('authScreen').style.display = '';
      setBtnLoading('regBtn', false, 'Register');
      return;
    }
    window._pendingRegPhone = '';
    r = await api('/account');
  } else {
    r = await api('/account', { timeoutMs: 10000 });
    if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (r.status === 'error' && (r.code === 'NOT_FOUND' || r.code === 'REGISTRATION_REQUIRED' || r.message === 'User not found')) {
      // Ghost account (Firebase user exists, our profile never finished in
      // an earlier session -- e.g. a crash/reload between account creation
      // and /register finishing) -- self-heal the same way.
      const reg = await registerCurrentUser(window._pendingRegPhone || '');
      if (reg.stale || !STATE.user || STATE.user.uid !== uid) return;
      if (reg.status !== 'success' && reg.status !== 'already_done') {
        await abandonUnfinishedSignup(reg);
        return;
      }
      r = await api('/account');
    }
  }
  // Same reasoning as above for the account fetch itself.
  if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
  if (r.status === 'error' && !window._pendingLoginSuccess && ((!r.code && /timed out|Could not reach|Too many requests/i.test(r.message || '')) || r.code === 'AUTH_UNAVAILABLE' || r.code === 'SERVER_ERROR')) {
    // Re-opening the app on a slow or dropped connection, a busy server (429) or a store outage (503) is not a reason to end
    // the login: show the login screen with the message and keep the session.
    // (A login the member just typed still signs out below, so a retry is clean.)
    hideLoadingScreen();
    $('authScreen').style.display = '';
    notify('Could not reach the server. Check your connection and try again.');
    return;
  }
  if (r.status === 'error') {
    hideLoadingScreen();
    if (r.code === 'BANNED') { notify(r.message); await window.fbSignOut(); return; }
    notify(r.message || 'Could not load your account');
    await window.fbSignOut();
    return;
  }
  STATE.account = r.account;
  // The member's OWN region wins over the hostname's: somebody who signed
  // up on the Kenyan site and then opens the Ugandan one still sees Kenyan
  // shillings, Kenyan prices and their own number rules, because that is
  // what the server will charge and pay them in.
  applyRegion(r.region);
  // Prefetch everything every tab needs, all in parallel, before the loading
  // screen ever comes down -- so the very first tab switch (and opening
  // Withdraw/Withdrawal Accounts/Records) is already cache-first-instant
  // instead of only becoming fast after a first visit to each one. This adds
  // no real time over the account fetch alone since it's parallel, not
  // sequential -- one network round trip's worth of latency, not four.
  // Only what the shell itself needs is awaited: the account (fetched above)
  // and _bootPromise, which carries settings -- Home cannot paint its
  // announcement or tagline without them. The per-screen datasets are fired
  // here and allowed to land underneath.
  //
  // This is why the skeleton loaders were never seen. Awaiting them all meant
  // that by the time the app became visible, every dataset a skeleton covers
  // was already in memory, so the "nothing cached yet" branch could not fire
  // on any screen.
  await waitForBootSettings(6000);
  hideLoadingScreen();
  $('app').style.display = '';
  showPage(STATE.page || 'home');
  maybeAnnounceOnEntry();
  ckAuthBoxEnd();
  if (signupFlow) { window._pendingLoginSuccess = false; ckSuccessToast('Success'); }
  else window._pendingLoginSuccess = false;
  // The invite-address pool, fetched behind the app rather than in front of
  // it, so even the FIRST open of the Referral screen has an address ready
  // and costs no round trip. Tiny (a few hostnames), un-awaited, and a
  // failure is silent -- shareOrigin() falls back to the current origin.
  refreshShareHost().catch(() => {});
  // Still prefetched, just not in front of the member. Each screen's own
  // render() re-fetches what it needs anyway, so whichever tab is open
  // repaints itself when its data arrives -- nothing here has to push to it.
  Promise.all([
    api('/investments'), api('/team/stats'), api('/bank/list'), api('/transactions')
  ]).then(([invR, teamR, bankR, txR]) => {
    // Signed out, or switched account, while these were in flight.
    if (!STATE.user || STATE.user.uid !== uid) return;
    if (invR.status === 'success') STATE.investments = invR.investments;
    if (teamR.status === 'success') STATE.teamStats = teamR;
    if (bankR.status === 'success') STATE.bankAccounts = bankR.accounts;
    if (txR.status === 'success') { STATE.transactions = txR.transactions; STATE.transactionsTruncated = !!txR.truncated; }
    saveCachedState(uid);
  }).catch(() => {});
}
// Runs right after painting instantly from cache -- reconciles with the
// real server state silently, no spinner, no repaint flicker (only patches
// the live numbers already on screen if Home happens to be open, matching
// renderHome()'s own patchHomeBalances() pattern rather than a full
// re-render). Errors here are non-fatal: the member is already looking at
// real (if slightly stale) data, so a failed background refresh just means
// try again on the next open, never a forced sign-out.
async function refreshAppDataInBackground(uid){
  try {
    const [accR, invR, teamR, bankR, txR] = await Promise.all([
      api('/account'), api('/investments'), api('/team/stats'), api('/bank/list'), api('/transactions')
    ]);
    // Signed out, or switched to a different account, while this was in
    // flight -- api()'s own authEpoch guard already turns each response
    // into a discarded {stale:true} error in that case, but bail out
    // explicitly too so a stale snapshot never gets written back to disk.
    if (!STATE.user || STATE.user.uid !== uid) return;
    if (accR.status === 'error' && accR.code === 'BANNED') { notify(accR.message); await window.fbSignOut(); return; }
    if (accR.status === 'success') STATE.account = accR.account;
    if (invR.status === 'success') STATE.investments = invR.investments;
    if (teamR.status === 'success') STATE.teamStats = teamR;
    if (bankR.status === 'success') STATE.bankAccounts = bankR.accounts;
    if (txR.status === 'success') { STATE.transactions = txR.transactions; STATE.transactionsTruncated = !!txR.truncated; }
    saveCachedState(uid);
    if (STATE.page === 'home') { patchHomeBalances(); paintMyAssetsInner(); }
  } catch (_) {}
}

// ── NAV ──
// The six bottom-nav icons are the owner's own artwork (see CLAUDE.md's
// "Icon assets" note), shipped as PNGs in user/ rather than inline SVG --
// the inactive state is greyed with a CSS filter, exactly as the mockups do
// it, so one file covers both states.
// 4 tabs now (owner's mockups), inline SVG (ICONS.*) instead of the raster
// PNGs the other 5 sibling projects' fork all inherited -- 'assets'/
// 'network' are the two NEW consolidated tabs (see renderAssets()/
// renderNetwork()); 'catalog'/'products'/'referral'/'team' stay valid,
// still-dispatchable STATE.page values (Account's own rows still route to
// some of them as an interim measure) even though nothing on the bottom
// bar links to them directly any more.
var NAV_ICON_SVG = {
  // Traced from the owner's close-up screenshots of the bottom bar.
  // The owner's own toiletries drawing (pump bottle, spray can, cream jar), traced exactly from his image: "Use this SVG for home icon, use exactly".
  home: '<svg viewBox="131.25 97.17 291.71 359.74" width="19.8" height="24.4" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 188.831 105.023 C 176.923 107.033, 166.913 111.137, 150.517 120.733 C 138.968 127.492, 136.598 130.387, 139.038 134.750 L 140.576 137.500 173.288 137.764 L 206 138.027 206 151.514 L 206 165 200.649 165 C 194.199 165, 189.306 166.560, 187.979 169.039 C 187.441 170.045, 187 174.471, 187 178.873 L 187 186.877 182.250 187.499 C 171.963 188.847, 163.440 193.649, 157.994 201.167 C 151.758 209.775, 152 204.832, 152 323.714 C 152 443.264, 151.606 435.816, 158.301 442.872 C 160.060 444.727, 163.300 447.079, 165.500 448.100 C 169.323 449.874, 174.629 449.957, 285.434 449.978 L 401.369 450 405.750 447.879 C 408.389 446.601, 411.199 444.145, 412.816 441.702 L 415.500 437.647 415.770 345.181 L 416.041 252.715 413.876 248.244 C 411.649 243.644, 404.448 238, 400.804 238 C 399.251 238, 399 237.100, 399 231.539 C 399 226.180, 398.627 224.730, 396.811 223.039 C 395.608 221.918, 393.387 221, 391.877 221 L 389.132 221 388.816 204.078 C 388.511 187.754, 388.414 187.064, 386.076 184.578 L 383.651 182 365.462 182 L 347.273 182 344.636 184.636 L 342 187.273 342 204.136 L 342 221 339.582 221 C 333.782 221, 331 224.848, 331 232.871 C 331 237.510, 330.812 237.882, 328.179 238.461 C 324.319 239.309, 318.602 244.212, 316.630 248.366 C 315.195 251.392, 315 257.433, 315 298.901 L 315 346 309.527 346 L 304.054 346 303.777 278.750 L 303.500 211.500 300.720 205.839 C 295.898 196.020, 287.478 190.012, 275.648 187.952 L 269 186.795 269 178.979 C 269 174.681, 268.720 170.435, 268.379 169.545 C 267.331 166.814, 262.410 165, 256.050 165 L 250 165 250 151.500 L 250 138 258.465 138 C 265.810 138, 267.067 137.744, 267.965 136.066 C 268.534 135.002, 269 128.097, 269 120.721 C 269 108.999, 268.770 107.102, 267.171 105.655 C 265.536 104.175, 261.547 104.012, 229.421 104.118 C 209.665 104.182, 191.399 104.590, 188.831 105.023 M 186.500 113.499 C 183.200 114.237, 178.475 115.567, 176 116.456 C 170.469 118.442, 151 129.169, 151 130.230 C 151 130.653, 175.750 131, 206 131 L 261 131 261 121.500 L 261 112 226.750 112.079 C 202.027 112.137, 190.831 112.532, 186.500 113.499 M 214 151.500 L 214 165 228 165 L 242 165 242 151.500 L 242 138 228 138 L 214 138 214 151.500 M 195 179.974 L 195 186.947 228 187.224 L 261.001 187.500 261 180.250 L 261 173 228 173 L 195 173 195 179.974 M 350.692 189.641 C 350.312 190.022, 350 197.233, 350 205.667 L 350 221 365.525 221 L 381.051 221 380.775 205.250 L 380.500 189.500 365.942 189.224 C 357.936 189.073, 351.073 189.260, 350.692 189.641 M 178.500 196.124 C 172.728 197.502, 166.994 201.840, 163.522 207.454 L 160.500 212.343 160.246 321.921 C 159.996 429.874, 160.022 431.548, 161.987 434.759 C 163.084 436.552, 165.448 438.912, 167.241 440.005 C 170.289 441.864, 172.325 441.993, 198.632 441.996 L 226.764 442 225.426 438.250 C 224.475 435.585, 224.075 428.383, 224.044 413.361 L 224 392.223 220.250 391.543 C 209.370 389.570, 198.691 381.184, 193.440 370.487 L 190.500 364.500 190.500 308 L 190.500 251.500 193.110 246 C 204.625 221.735, 236.198 216.103, 255.048 234.952 C 257.839 237.744, 261.333 242.610, 262.812 245.764 L 265.500 251.500 265.787 298.750 L 266.074 346 281.037 346 L 296 346 296 280.468 C 296 209.278, 296.190 211.872, 290.407 204.289 C 289.015 202.464, 285.541 199.740, 282.688 198.235 L 277.500 195.500 230 195.334 C 202.641 195.239, 180.804 195.574, 178.500 196.124 M 362 203 C 360.487 205.827, 362.374 209, 365.567 209 C 368.435 209, 369.489 207.083, 368.589 203.498 C 367.799 200.352, 363.587 200.034, 362 203 M 339 233.500 L 339 238 365 238 L 391 238 391 233.500 L 391 229 365 229 L 339 229 339 233.500 M 220.186 232.510 C 210.487 235.214, 204.345 240.672, 199.713 250.706 C 197.504 255.492, 197.501 255.591, 197.809 308.500 C 198.117 361.426, 198.121 361.507, 200.429 366.586 C 203.359 373.035, 208.871 378.565, 215.398 381.605 C 223.106 385.194, 223.612 384.985, 224.352 377.907 C 226.116 361.027, 237.465 349.530, 255.332 346.524 L 259.163 345.879 258.648 300.228 L 258.133 254.578 254.817 248.077 C 248.212 235.131, 233.886 228.691, 220.186 232.510 M 325.923 248.923 C 323.044 251.802, 323 252.013, 323 262.923 L 323 274 365.500 274 L 408 274 408 263.934 C 408 253.495, 407.244 250.697, 403.633 247.772 C 401.701 246.207, 398.082 246.042, 365.173 246.022 L 328.846 246 325.923 248.923 M 323 296.500 L 323 312 365.500 312 L 408 312 408 296.500 L 408 281 365.500 281 L 323 281 323 296.500 M 323 332.887 L 323 345.773 340.250 346.223 C 354.941 346.606, 358.338 346.999, 363.147 348.870 C 370.653 351.790, 376.890 357.464, 381.073 365.179 L 384.500 371.500 384.802 403.159 C 385.053 429.537, 384.853 435.417, 383.603 438.409 L 382.102 442 391.101 442 C 401.151 442, 404.909 440.691, 406.805 436.528 C 407.687 434.593, 408 418.979, 408 376.953 L 408 320 365.500 320 L 323 320 323 332.887 M 252.500 354.907 C 244.854 356.807, 238.743 361.826, 235.030 369.255 C 232.342 374.634, 232 376.318, 232 384.160 L 232 393 304.500 393 L 377 393 376.994 384.750 C 376.991 380.212, 376.523 374.824, 375.954 372.775 C 374.409 367.211, 369.182 361.090, 363 357.602 L 357.500 354.500 306.500 354.331 C 278.450 354.238, 254.150 354.497, 252.500 354.907 M 232 417.453 C 232 428.079, 232.423 434.834, 233.195 436.528 C 235.737 442.108, 234.316 442, 305.373 442 L 370.846 442 373.923 438.923 L 377 435.846 377 418.423 L 377 401 304.500 401 L 232 401 232 417.453"/></svg>',
  assets: '<svg viewBox="-10.58 -10.64 565.55 483.02" width="23.7" height="20.3" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 256.9 0.3 C 254.8 0.5, 253.9 0.8, 253 1.8 C 251.9 3, 251.8 3.5, 251.4 12.4 C 251.3 17.5, 250.9 22.3, 250.6 23.1 C 249.9 24.9, 247.9 26.1, 240.4 29.5 C 232.8 33, 230.3 34.4, 226.5 37.3 C 216.2 45.2, 210.3 56.2, 209.1 69.9 C 206.9 95.1, 219.2 109.9, 254.5 124.5 C 274.3 132.7, 281.2 137.9, 283.1 146.3 C 284.3 152.1, 280.2 159.8, 274.1 162.8 C 264 167.9, 251.5 167.7, 234.4 162.2 C 230.7 161, 226.5 159.5, 218.6 156.4 C 216.1 155.4, 215.9 155.4, 215 156.2 C 214 157.2, 212.4 161.5, 209.7 170.5 C 208.7 173.9, 207.5 178.2, 207 179.9 L 206 183.1 208.1 185.3 C 212.1 189.6, 222.5 193.6, 237.6 196.8 C 243.4 198, 246.9 199.1, 247.8 200.1 C 248.5 200.8, 248.8 202.8, 249.2 210.7 C 250 224.6, 250.1 224.7, 263.5 224.7 C 270.8 224.7, 272 224.6, 273.7 223.7 C 277.2 222, 277.6 220.8, 278 209.8 C 278.3 202.7, 278.6 199.8, 279.2 198.7 C 280 197.1, 281.1 196.5, 292 191.4 C 304.1 185.7, 312.1 178.4, 317.4 168 C 321.3 160.5, 322.7 154.8, 322.7 146.3 C 322.6 131, 316.2 118.1, 303.6 108 C 296.4 102.2, 289.1 98.3, 273 91.5 C 256.4 84.5, 249 78.6, 248.2 71.6 C 247.4 65.4, 251.6 59.6, 258.3 57.2 C 260.3 56.4, 262.3 56.3, 269.8 56.3 C 280.9 56.3, 287.1 57.5, 299.3 62 C 305.8 64.4, 307 64.3, 308.4 61.3 C 311.6 54.3, 315.5 39.2, 314.7 36.3 C 313.9 33.2, 305.7 29.6, 292 26.5 C 280 23.8, 279.5 23.4, 279.5 17.6 C 279.5 11.3, 278.7 4.7, 277.8 3.3 C 276.4 1.3, 273.9 0.6, 266.5 0.4 C 262.8 0.2, 258.5 0.2, 256.9 0.3 M 518 61.3 C 498 62, 459.3 63.9, 445.3 65 C 432.4 66, 430.6 66.4, 428.5 68.5 C 427 70, 426.5 71, 426.2 72.8 C 425.3 78.3, 425.3 78.2, 445.3 98.5 C 452.3 105.5, 458 111.4, 458 111.7 C 458.1 112.2, 263 307.5, 262.3 307.5 C 262 307.5, 239.3 285, 211.8 257.5 C 152.4 198.3, 147.7 193.7, 140.6 188.9 C 133.1 183.7, 128.5 184.5, 118.8 192.5 C 112.1 198.1, 105.4 204.6, 70.8 239 C 17.1 292.3, 6 303.9, 1.7 311.3 C 0.5 313.4, 0.3 314.3, 0.3 317.5 C 0.3 320.8, 0.5 321.7, 2.1 325 C 5.4 332, 11.7 338.8, 17 341.2 C 20.2 342.6, 27.8 342.9, 31.7 341.8 C 34.2 341.1, 35.3 340.3, 39.7 336.1 C 48.8 327.5, 69.2 307.4, 96.8 280.1 C 129.2 247.8, 131.2 245.9, 132.2 246.1 C 133.3 246.3, 138.9 251.8, 190 302.5 C 239.3 351.3, 244.3 356.2, 250.8 361.2 C 256.6 365.8, 258.2 366.5, 262.9 366.5 C 265.9 366.5, 267.2 366.3, 268.8 365.4 C 274.2 362.5, 281.7 355.3, 373.5 263.7 C 435.9 201.5, 478.3 159.5, 487.9 150.3 L 492 146.4 493.7 147.7 C 494.6 148.4, 501.1 154.5, 508.1 161.3 C 515 168, 522.1 174.6, 523.7 175.8 C 528.3 179.3, 531.1 179.3, 534.8 175.9 C 538.9 172.2, 539 171.7, 539.8 160.4 C 541.2 140.2, 541.5 135.1, 542 124.5 C 542.3 118.6, 542.7 109.4, 543 104 C 543.3 98.6, 543.6 88.3, 543.8 81 L 544.1 67.8 542.6 65.4 C 540.2 61.8, 539.1 61.4, 530.3 61.3 C 526.1 61.2, 520.6 61.2, 518 61.3 M 461.1 208.6 L 430.5 239.2 430.5 350.4 L 430.5 461.5 469.5 461.5 L 508.5 461.5 508.6 328.4 C 508.6 255.2, 508.6 194.9, 508.5 194.6 C 508.4 193.9, 492.6 178, 492 178 C 491.9 178, 478 191.8, 461.1 208.6 M 370.9 298.9 L 332.5 337.3 332.5 399.4 L 332.5 461.5 371.5 461.5 L 410.5 461.5 410.5 361 C 410.5 280.8, 410.4 260.5, 409.9 260.5 C 409.5 260.5, 392 277.8, 370.9 298.9 M 137.5 283.2 C 137.3 283.3, 137.3 323.5, 137.4 372.4 L 137.5 461.5 175.9 461.2 C 198.2 461, 214.5 460.7, 214.8 460.4 C 215.1 460.1, 215.3 442.5, 215.4 410.1 L 215.6 360.3 176.9 321.7 C 155.7 300.4, 138.1 283, 138 283 C 137.8 283, 137.6 283.1, 137.5 283.2 M 90.1 318.7 C 53 355.6, 49.9 358.4, 43.3 361.8 C 41.2 362.9, 39.5 364.1, 39.4 364.5 C 39.3 364.9, 39.3 386.8, 39.4 413.3 L 39.5 461.5 78.5 461.5 L 117.5 461.5 117.5 377 C 117.5 318.3, 117.3 292.5, 117 292.5 C 116.7 292.5, 104.6 304.3, 90.1 318.7 M 301.2 368.4 C 295.7 373.9, 289.6 379.5, 287.7 380.9 C 273.5 391.6, 254.9 392.3, 239.1 382.7 C 237.1 381.5, 235.2 380.5, 234.9 380.5 C 234.1 380.5, 234.2 460, 235 460.5 C 235.6 460.9, 311.5 461.6, 312.1 461.2 C 312.3 461.1, 312.5 437.9, 312.5 409.7 C 312.5 369.1, 312.4 358.5, 311.9 358.5 C 311.5 358.5, 306.7 363, 301.2 368.4"/></svg>',
  network: '<svg viewBox="-11.57 -11.54 549.17 603.85" width="20.9" height="22.9" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 119.9 0.3 C 119.7 0.5, 118.5 0.8, 117.2 1.1 C 111.4 2.1, 104 7.5, 100.7 13.1 C 98.9 16.3, 97 22.4, 97 25.3 C 97 27, 96.9 27.1, 95.9 26.8 C 79.7 21.7, 65.4 28.4, 59.4 44 C 58.9 45.4, 58.7 57.2, 58.5 105.3 C 58.4 138.1, 58.1 165.1, 57.9 165.3 C 57.7 165.5, 55.5 163.7, 53.1 161.4 C 46.6 155.1, 42 152.1, 35.8 150 C 32.8 149, 31.3 148.8, 26.3 148.8 C 20.7 148.8, 20 148.9, 16.7 150.3 C 4.8 155.4, -1.3 165.9, 0.4 178.9 C 1.3 186.6, 5.5 194.1, 12.7 201 C 17.2 205.2, 15.8 203.8, 30.9 219.3 C 38.1 226.7, 47.8 236.4, 52.6 240.8 C 57.3 245.2, 61.4 249, 61.7 249.3 C 62.2 249.7, 73.3 259, 76.1 261.3 C 76.9 261.9, 77 264.4, 77 300.9 C 77 330.5, 76.9 339.9, 76.4 340.4 C 76 340.8, 74.2 341, 71.8 341 C 66.6 341, 64.2 341.6, 60.7 343.7 C 55.1 347, 50.3 353, 48.6 359 C 47 364.3, 46.9 368.1, 47.9 373.2 C 48.5 375.9, 48.8 378.4, 48.7 378.6 C 48.6 378.8, 47.2 379, 45.6 379 C 36.3 379, 27.2 386.9, 24 397.9 C 22.8 402, 22.8 410, 24 413.8 C 25.1 417.3, 25 417.7, 23 417.9 C 13.7 418.5, 6.5 423.9, 2.2 433.5 C -0.9 440.1, -0.6 449.5, 2.7 456.7 C 6.4 464.7, 12.1 469.3, 20.2 470.9 C 22.6 471.4, 24.6 471.9, 24.8 472.1 C 24.9 472.2, 24.6 474.1, 24 476.2 C 22.7 481, 22.7 484.9, 24.1 490 C 26.5 499.2, 32.1 505.9, 40.2 508.9 C 42 509.7, 48.6 509.8, 100.1 510 C 131.9 510.1, 158.1 510.4, 158.3 510.6 C 158.7 511, 158.4 511.5, 153.8 516.8 C 146.1 525.9, 143.1 533, 143 542.2 C 143 547.7, 143.6 550.2, 146 555.3 C 151.9 567.3, 166.6 572.3, 178.9 566.3 C 182.6 564.5, 188.9 559.7, 191.2 557 C 192.9 555, 195.9 551.7, 208.5 538.5 C 220 526.4, 224 522.1, 227.6 518 C 235.8 508.5, 240.7 502.5, 245.7 495.9 L 248.6 492 273.3 492 L 298 492 298 499.1 C 298 506.7, 298.7 510.8, 300.4 514.6 C 304.7 523.9, 314.6 530, 325.3 530 C 328.4 530, 332.8 529.2, 335.1 528.3 C 335.9 527.9, 336.2 528.3, 336.1 529.5 C 336 530.6, 337.1 537.5, 337.5 538.4 C 337.8 539, 338.3 540.1, 338.6 540.9 C 341.2 546.8, 347.3 552.2, 353.8 554.6 C 358.4 556.2, 367.2 556.5, 371.4 555 C 373.2 554.4, 374.7 554, 374.7 554.1 C 374.8 554.2, 375.1 556.1, 375.4 558.4 C 377.5 573.5, 393.1 583.7, 408.5 579.9 C 417.3 577.7, 425.3 570.6, 427.5 563 C 427.8 561.8, 428.3 560.1, 428.6 559.3 C 428.8 558.5, 429 557, 429 555.9 C 429 553.6, 428.6 553.7, 434 555.2 C 435.5 555.7, 438.1 556, 439.8 556 C 452.2 556, 461.6 549.4, 466.4 537.3 C 467.2 535.5, 467.3 529.2, 467.5 475.7 C 467.6 442.9, 467.9 415.9, 468.1 415.7 C 468.3 415.5, 470.6 417.3, 473.1 419.7 C 479.6 425.9, 483.9 428.7, 490.5 431.1 C 495.4 432.8, 504.4 432.7, 508.9 430.8 C 515.9 428, 520.4 423.9, 523.3 417.9 C 527.9 408, 526.6 397.3, 519.4 387.2 C 516.5 383.1, 476.6 342.7, 465.7 332.9 C 464 331.4, 452.5 321.8, 449.9 319.7 C 449.1 319.1, 449 316.6, 449 280.1 C 449 250.5, 449.1 241.1, 449.6 240.6 C 450 240.2, 451.6 240, 453.7 240 C 457.5 240, 460.3 239.3, 463 237.8 C 464 237.3, 465.4 236.5, 466.1 236.2 C 469.5 234.4, 473.7 228.5, 476.5 221.5 C 477.5 219.1, 477.5 206.5, 476.6 205.4 C 476.2 204.9, 476 204, 476.1 203.4 C 476.2 202.4, 476.6 202.2, 479.5 201.9 C 488.2 201.1, 494.9 196.3, 498.9 188 C 501.1 183.5, 502 179.6, 502 174.9 C 502 171.8, 501.2 167.4, 500.4 165.7 C 499.5 163.7, 500.2 163.1, 503.7 162.9 C 509.4 162.5, 516.4 158.1, 520 152.5 C 526.4 142.5, 526.5 130.7, 520.2 120.6 C 516.1 114.2, 510.6 110.7, 503.1 109.7 C 500.1 109.3, 499.6 108.7, 500.4 106.6 C 500.8 105.9, 501.2 103.7, 501.4 101.8 C 503 88.4, 496.4 76.7, 484.4 71.8 L 481.8 70.8 425.3 70.6 C 394.2 70.6, 368.5 70.4, 368.1 70.2 C 367.2 69.9, 367.7 69.2, 370.5 66.2 C 375.7 60.6, 379.6 54.5, 381.8 48.3 C 382.9 45, 383.3 35.8, 382.5 32 C 380.2 21.5, 371.5 13.4, 361.2 12.2 C 358.3 11.9, 350.8 12.7, 349.8 13.5 C 349.5 13.7, 348.5 14.1, 347.5 14.5 C 344.6 15.6, 338.9 19.7, 336.2 22.6 C 321.9 37.6, 299.9 61.2, 296.9 64.8 C 286 77.6, 284.4 79.5, 283.5 80.7 C 283.1 81.3, 282.6 82, 282.4 82.3 C 282.1 82.5, 281 84.2, 279.7 85.9 L 277.5 89 252.7 89 L 228 89 228 82.3 C 228 69.6, 225.2 62.4, 218.2 57 C 212.5 52.5, 209.3 51.4, 201.7 51.1 C 196.4 50.9, 195.1 51.1, 191 52.7 C 190.3 53, 190.1 52.3, 189.6 48.3 C 188.9 43, 187.9 40.3, 185 36.1 C 178.5 26.4, 165.1 22.2, 153.4 26.2 C 151.1 27, 151.4 27.3, 150.6 22.1 C 149 12, 140.8 3.2, 130.8 0.9 C 127.7 0.2, 120.4 -0.2, 119.9 0.3 M 121 16 C 118.3 16.6, 115.7 18.6, 114.3 21.3 C 113.3 23.2, 113.2 23.8, 113.1 73.8 C 113 120.4, 112.9 124.3, 112.2 124.9 C 111.3 125.5, 99.3 125.8, 97.8 125.2 C 97.1 124.9, 97 121.2, 97 88.5 C 97 66.2, 96.8 51.1, 96.5 49.5 C 94.6 39.7, 82.1 37, 76.4 45.3 C 75.7 46.4, 74.9 48.2, 74.7 49.3 C 74.6 50.4, 74.2 80.1, 74 115.3 C 73.7 150.5, 73.3 181.1, 73.1 183.3 L 72.8 187.3 70.3 188.6 C 64.2 191.8, 61.3 190.3, 45.8 175.8 C 37.3 167.9, 37.1 167.7, 33.6 165.9 C 29.4 163.8, 25.4 163.4, 22.4 164.9 C 13 169.4, 14.1 181, 24.8 191 C 26.4 192.4, 33.9 199.8, 41.5 207.2 C 49.1 214.7, 57.8 223.2, 61 226 C 64.2 228.9, 67.8 232.2, 69 233.3 C 71.5 235.7, 80.3 243, 85 246.6 C 88.4 249.4, 91.9 254.3, 93.6 258.8 C 94.7 261.7, 94.8 261.8, 95 301.3 L 95.3 340.8 141.9 340.9 C 176 341, 188.8 340.9, 189.3 340.4 C 189.9 340, 190 332.4, 190 295.9 C 190 257.7, 190.1 251.8, 190.8 250.5 C 191.2 249.7, 192.8 248.1, 194.5 247 C 201 242.6, 207.4 232.5, 210.4 221.8 L 211.7 217.3 211.9 146.1 L 212 74.9 211 72.7 C 209.6 69.8, 207 67.7, 203.7 66.7 C 199.2 65.4, 194 67.4, 191.4 71.5 L 190 73.7 190 98.5 C 190 121.5, 189.9 123.5, 189.1 124.4 C 188.3 125.4, 187.7 125.5, 182.2 125.5 C 178.5 125.6, 175.7 125.4, 175.1 125 L 174 124.5 174 86.8 C 174 44.2, 174.2 46.5, 170.1 42.9 C 165.6 39.1, 159.9 39.1, 155.4 42.9 C 151.8 46, 152 43.8, 152 85.6 C 152 118.9, 151.9 123.4, 151.2 124.4 C 150.5 125.4, 150.1 125.5, 143.5 125.5 C 137.5 125.5, 136.6 125.4, 135.8 124.6 C 135.1 123.7, 135 119.5, 135 73.5 C 135 23.3, 135 23.2, 133.9 21.5 C 132.5 19.2, 131 17.5, 129.5 16.8 C 127.7 15.9, 123.7 15.5, 121 16 M 352.6 29.5 C 348.9 31.6, 347.8 32.4, 342.8 37.9 C 340.4 40.6, 334.5 46.9, 329.8 52 C 311.2 72.1, 297.9 88, 290.8 98.3 C 290 99.5, 287.9 101.4, 286.1 102.6 C 283 104.6, 281.9 105.2, 279.3 106.3 C 278.7 106.6, 267 106.9, 253.3 107 L 228.3 107.3 228 133.5 C 227.9 147.9, 227.8 169.3, 227.9 180.9 L 228 202 255.6 202 C 288.9 202, 287.8 201.9, 291 206.5 C 293.4 210, 298.4 215, 299.3 215 C 299.7 215, 300 215.2, 300.1 215.4 C 300.6 216.7, 308 220.7, 312.6 222.2 C 319.3 224.3, 316.4 224.3, 387.8 224.3 L 455.8 224.3 457.7 222.9 C 461.3 220.4, 463.6 215.3, 462.8 211.4 C 462 207.1, 458.5 203.2, 454.8 202.4 C 453.7 202.2, 442.2 202, 429.2 202 C 411.6 202, 405.5 201.8, 405.1 201.4 C 404.1 200.4, 404.3 187.8, 405.3 186.8 C 406 186.1, 410.1 186, 443.1 186 C 485.5 186, 482.4 186.4, 485.4 181.3 C 486.8 179, 487 178.2, 487 175.2 C 487 170.6, 485.7 167.9, 482.3 165.6 L 479.9 164 442.7 164 L 405.6 164 404.8 162.9 C 403.6 161.2, 403.7 150, 404.9 148.6 L 405.8 147.5 454.5 147.4 L 503.3 147.3 505.2 145.8 C 508.5 143.3, 510 140.4, 510 136.5 C 510 132.5, 509.2 130.3, 506.9 128.2 C 503.3 124.8, 507.1 125, 453.9 125 C 417.1 125, 405.6 124.9, 405.1 124.4 C 404.4 123.7, 404.2 110.7, 404.9 109.6 C 405.2 109.2, 413.8 109, 442.6 108.9 L 479.8 108.8 481.9 107.4 C 485.1 105.3, 486.7 102.5, 486.9 98.7 C 487.3 92.7, 484.1 87.9, 479.1 86.8 C 478.2 86.6, 449.2 86.2, 414.8 86 C 380.4 85.7, 351 85.3, 349.5 85.1 C 346.8 84.8, 346.7 84.7, 345.4 82 C 343.4 77.9, 343.6 76.2, 346.7 71.5 C 349 67.9, 358.4 56.6, 362.4 52.6 C 363.4 51.5, 365.8 47.9, 367 45.5 C 368 43.7, 368.2 42.5, 368.2 39 C 368.2 35, 368.1 34.5, 366.8 32.6 C 363.5 27.8, 357.9 26.6, 352.6 29.5 M 226.5 222.4 C 226.2 223.4, 226 224.6, 226 225.1 C 226 225.6, 225.8 226.4, 225.5 226.9 C 225.3 227.4, 224.6 229.3, 224 231.2 C 221.7 238.7, 214 251, 208.9 255.5 C 208 256.2, 208 258.6, 208.1 298.8 L 208.3 341.3 211 341.8 C 221.3 343.9, 231.5 349.3, 240.6 357.5 L 243.9 360.5 271.4 360.5 L 299 360.5 299.5 358.6 C 299.8 357.6, 300 356.4, 300 355.9 C 300 355.4, 300.2 354.6, 300.5 354.1 C 300.7 353.6, 301.4 351.7, 302 349.8 C 304.3 342.2, 312.6 328.9, 317.1 325.6 C 317.9 325, 318 322.5, 318 282.3 L 318 239.6 315.9 239.3 C 305.7 237.6, 292.1 230.5, 284.5 222.8 L 282.3 220.5 254.7 220.5 L 227 220.5 226.5 222.4 M 336.3 240.3 C 336.2 240.5, 336 260.4, 336 284.5 C 336 314.9, 335.8 328.8, 335.5 329.9 C 335.1 331, 333.8 332.3, 331.6 333.9 C 323.4 339.8, 317.2 350.7, 314.7 363.3 C 314.2 366.1, 314 379.8, 314 436.8 L 314 506.8 315.4 509.1 C 316.2 510.3, 317.5 511.8, 318.2 512.4 C 323.1 516.2, 331.3 514.8, 334.6 509.6 L 336 507.3 336.1 482.8 C 336.1 469.3, 336.3 457.7, 336.4 457 C 336.8 455.8, 336.8 455.7, 343.7 455.6 C 348.4 455.5, 350.8 455.7, 351.3 456 C 351.9 456.5, 352 462.8, 352 494.3 C 352 530.6, 352 532, 353 534.1 C 354.1 536.7, 354.8 537.4, 356.8 538.9 C 360.7 541.6, 366.8 541.3, 370.5 538.1 C 374.2 535, 374 537.2, 374 495.3 C 374 462.1, 374.1 457.6, 374.8 456.6 C 375.5 455.6, 375.9 455.5, 382.8 455.5 C 389.4 455.5, 390 455.6, 390.5 456.5 C 390.8 457.1, 391 474, 391 507.6 L 391 557.8 392.5 560.1 C 394.7 563.6, 397.7 565.1, 402 565.1 C 407.3 565.1, 410.9 562.7, 412.4 558.1 C 412.8 556.8, 413 542.8, 413 506.5 C 413 468.4, 413.1 456.6, 413.6 456.1 C 414.2 455.5, 426.7 455.2, 428.2 455.8 C 428.9 456.1, 429 459.8, 429 492.5 C 429 515, 429.2 529.9, 429.5 531.5 C 430.8 538.3, 437 541.9, 444 540 C 446.9 539.2, 450.2 536, 450.9 533.2 C 451.3 531.9, 451.6 509.3, 452 466.5 C 452.3 430.9, 452.7 400, 452.9 397.8 L 453.3 393.8 455.8 392.4 C 461.6 389.2, 464.9 390.9, 480 405.2 C 489 413.8, 494.3 417, 499.2 417 C 503.5 417, 507.1 414.7, 509.3 410.4 C 510.4 408.3, 510 403, 508.6 400 C 507.4 397.3, 503.4 391.8, 501.9 390.8 C 501.3 390.4, 494.3 383.6, 486.3 375.7 C 464.2 353.8, 457.2 347.3, 444.7 337.3 C 438 332, 435.9 329.6, 433.7 325.1 C 431.3 320.3, 431.3 320.6, 431 279.5 L 430.8 240.3 383.7 240.1 C 357.8 240.1, 336.5 240.1, 336.3 240.3 M 68.2 357.6 C 65.4 359.1, 64.7 359.8, 63.2 362.8 C 60.7 368.2, 62.5 374.5, 67.5 377.7 C 69.2 378.7, 69.5 378.8, 95.1 378.9 L 120.9 379 121.4 380.3 C 121.7 381, 122 384, 122 387 C 122 391.7, 121.9 392.5, 121 393.7 L 119.9 395 82.3 395 C 45.2 395, 44.7 395, 43.1 396 C 40.9 397.4, 40.3 398, 39 400.2 C 35.9 405.7, 38.1 413.2, 43.6 416 C 45.4 417, 47 417, 82.7 417 C 119.3 417, 120 417, 121 418 C 121.9 418.9, 122 419.7, 122 425.2 C 122 430.4, 121.9 431.6, 121.1 432.4 L 120.3 433.5 71 433.6 L 21.8 433.8 20 435 C 16.1 437.7, 15 439.9, 15 444.9 C 15 449.2, 16.3 451.9, 19.4 454.2 L 21.6 455.8 70.9 455.9 L 120.3 456 121.1 457.1 C 121.8 457.9, 122 459.1, 122 463.8 C 122 467, 121.8 470, 121.4 470.7 L 120.8 472 84 472 C 59.9 472, 46.6 472.2, 45.4 472.5 C 39.7 474.1, 36.2 482.2, 38.7 488.1 C 39.7 490.4, 42.8 493.4, 44.9 494 C 46 494.3, 68.7 494.6, 102.5 494.7 C 133.2 494.9, 162.9 495.3, 168.5 495.6 C 179.4 496.2, 179.2 496.1, 180.5 498.9 C 180.8 499.5, 181.3 500.6, 181.6 501.2 C 181.9 501.9, 182 503.3, 181.8 504.3 C 181.6 506.1, 177.4 512.9, 174.8 515.9 C 174.1 516.6, 170.8 520.5, 167.3 524.5 C 160.8 532, 158.9 535, 158 539.4 C 155.4 551.4, 166.9 557.4, 177.1 549.3 C 178.2 548.5, 181.4 545.2, 184.3 542 C 187.2 538.8, 192 533.7, 195 530.5 C 203.9 520.9, 212.9 510.7, 217.8 504.9 C 218.3 504.3, 220.5 501.6, 222.7 499 C 224.9 496.4, 228.9 491.3, 231.6 487.6 C 238.1 478.9, 241.9 476, 248.9 474.6 C 250.7 474.2, 259.5 474, 274.8 474 L 298 474 298.1 447.4 C 298.2 432.7, 298.2 411.4, 298.1 399.9 L 298 379 269.9 379 C 250.1 378.9, 241.1 378.7, 239.5 378.3 C 237.6 377.8, 237 377.3, 235.4 375 C 233.1 371.8, 227.6 366, 226.7 366 C 226.4 366, 226 365.8, 225.9 365.6 C 225.6 364.8, 221.2 362.1, 218 360.6 C 214.5 359, 209.9 357.7, 205.8 357 C 204.4 356.8, 173.3 356.6, 136.7 356.5 L 70.2 356.5 68.2 357.6"/></svg>',
  share: '<svg viewBox="-7.64 -7.74 407.78 407.43" width="21.8" height="21.8" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 56.7 0.2 C 47.1 1.1, 36 4.9, 28.8 9.6 C 21.6 14.2, 14.4 21.5, 9.6 28.7 C 5.7 34.6, 2.4 43.3, 0.8 52 C 0.2 55, 0.2 61.7, 0.2 196 C 0.2 330.3, 0.2 337, 0.8 340 C 2.4 348.7, 5.7 357.2, 9.6 363.2 C 14.2 370.4, 21.5 377.6, 28.7 382.4 C 34.7 386.3, 44.3 389.8, 53 391.4 C 56.7 392, 335.3 392, 339 391.4 C 347.7 389.8, 357.3 386.3, 363.3 382.4 C 372.5 376.4, 380.6 367.5, 385.2 358.2 C 388.6 351.5, 391.7 340.8, 391.7 335.8 C 391.7 335, 391.8 334.3, 392 334.2 C 392.4 333.9, 392.4 84.2, 392 36.7 L 391.8 9.5 391.1 7.8 C 390 5.5, 386.1 1.7, 383.8 0.8 C 382.2 0.2, 380.4 0.2, 320.5 0.2 L 258.8 0.2 256.9 0.9 C 254.1 2.1, 251.2 4.9, 249.8 7.8 C 248.8 9.9, 248.7 10.5, 248.7 12.9 C 248.7 18.4, 251.3 22.4, 256.3 24.8 L 258.5 25.8 302.3 26 C 326.4 26.1, 346.2 26.2, 346.3 26.3 C 346.3 26.3, 346.3 26.6, 346.3 26.9 C 346.3 27.2, 298.7 75, 240.5 133.1 C 182.3 191.2, 134.2 239.4, 133.7 240.3 C 129.9 245.9, 130.5 252.3, 135.2 256.9 C 139.9 261.5, 146.1 262.1, 151.7 258.3 C 152.6 257.8, 200.8 209.7, 258.9 151.5 C 317 93.3, 364.8 45.7, 365.1 45.7 C 365.4 45.7, 365.7 45.7, 365.7 45.8 C 365.8 45.8, 365.9 65.6, 366 89.7 L 366.2 133.5 367.2 135.7 C 368.8 139, 370.8 141.1, 373.8 142.3 C 379 144.5, 384.4 143.3, 388.2 139.3 C 390.2 137.2, 390.8 136.1, 391.5 133.6 C 391.9 132.1, 392 139, 391.9 189 C 391.9 236.4, 391.9 245.9, 391.5 244.7 C 390 239.3, 386 235.7, 380.8 235 C 375.1 234.2, 369.8 237, 367.2 242.3 L 366.2 244.5 366 289.2 C 365.8 317.7, 365.6 334.6, 365.4 335.8 C 364.5 341.2, 361.5 348.2, 358.8 351.4 C 358 352.3, 357.1 353.4, 356.7 354 C 355.5 355.7, 349.4 360.3, 346.4 361.8 C 342.2 364, 338 365.2, 332.9 365.6 C 326.9 366.2, 65.1 366.2, 59.1 365.6 C 54 365.2, 49.8 364, 45.6 361.8 C 42.6 360.3, 36.5 355.7, 35.3 354 C 34.9 353.4, 34 352.3, 33.2 351.4 C 29.8 347.4, 27 339.7, 26.4 332.8 C 25.9 327.1, 25.9 64.9, 26.4 59.2 C 27 52.3, 29.8 44.6, 33.2 40.6 C 34 39.7, 34.9 38.6, 35.3 38 C 36.5 36.3, 42.5 31.7, 45.5 30.2 C 48.6 28.6, 53 27.1, 56.2 26.6 C 57.4 26.4, 75.6 26.2, 102.8 26 L 147.5 25.8 149.7 24.8 C 156.2 21.6, 159 14, 156 7.5 C 154.8 5.1, 151.6 2, 149.2 1 L 147.2 0.2 102.5 0.1 C 77.9 0.1, 57.3 0.2, 56.7 0.2 M 0.2 196 C 0.2 272.2, 0.2 303.3, 0.3 265.3 C 0.3 227.2, 0.3 164.8, 0.3 126.8 C 0.2 88.7, 0.2 119.8, 0.2 196"/></svg>',
  account: '<svg viewBox="-9.03 -9.06 387.77 480.2" width="19.7" height="24.4" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 175.3 0.6 C 167.7 1.3, 163.3 2.1, 156.3 3.8 C 152.9 4.6, 145.8 6.8, 144.3 7.5 C 143.7 7.7, 142.7 8.1, 142 8.4 C 125.8 15.1, 113.2 23.7, 101.1 36.2 C 96.6 40.9, 89.8 49.3, 88.2 52.2 C 87.9 52.8, 86.5 55.1, 85.2 57.3 C 82.8 61.1, 81.3 64.1, 79 69.3 C 78.4 70.6, 77.6 72.4, 77.2 73.3 C 75.3 77.7, 72.2 88.7, 71 95.3 C 70.7 97.2, 70.2 100, 70 101.5 C 69.3 105.2, 69.4 126.4, 70.1 130.4 C 71.9 141.3, 74 149.8, 76.1 155 C 76.4 155.7, 76.8 156.7, 77 157.3 C 86.9 183.1, 107.1 205.4, 132.3 218.3 C 135.6 219.9, 138.9 221.6, 139.8 221.9 C 145.5 224.1, 147.1 224.7, 149.6 225.5 C 152.1 226.3, 155.5 227.2, 161.3 228.5 C 175.7 231.7, 193.3 231.7, 207.8 228.5 C 216 226.6, 219.3 225.7, 225 223.5 C 226.5 222.9, 228.4 222.2, 229.3 221.9 C 236.2 219.2, 249.4 211.3, 257.2 205 C 269.6 195, 280.7 181.1, 287.6 167 C 294 153.7, 295.7 148.3, 299 130.2 C 299.6 126.5, 299.7 105.2, 299 101.5 C 298.8 100, 298.3 97.2, 298 95.3 C 296.8 88.7, 293.7 77.7, 291.8 73.3 C 291.4 72.4, 290.6 70.6, 290 69.3 C 287.7 64.1, 286.2 61.1, 283.8 57.3 C 282.5 55.1, 281.1 52.8, 280.8 52.3 C 277.1 45.5, 262.4 29.9, 253.5 23.3 C 248.5 19.6, 239.7 14.1, 236 12.4 C 228 8.7, 226.4 8, 225.8 8 C 225.5 8, 225 7.8, 224.7 7.6 C 224.5 7.4, 222.6 6.7, 220.5 6 C 218.4 5.4, 216.2 4.7, 215.5 4.5 C 214.3 4.1, 211.4 3.4, 207.4 2.5 C 197.5 0.4, 185.1 -0.4, 175.3 0.6 M 48.3 277.3 C 48 277.4, 46.2 277.7, 44.3 278 C 33.5 279.4, 24.3 283.9, 16.1 291.7 C 11.7 295.9, 9.1 299.3, 5.5 305.8 C 4.3 308, 2.7 312.3, 1.4 316.8 C 0.3 320.5, 0.3 321.7, 0.3 336.3 C 0.3 351.9, 0.6 355.8, 2.4 362.5 C 2.8 364, 3.2 365.9, 3.4 366.6 C 3.5 367.4, 3.8 368.1, 4.1 368.3 C 4.3 368.4, 4.5 369, 4.5 369.5 C 4.5 370.1, 4.7 370.9, 4.9 371.4 C 5.2 371.9, 5.6 372.8, 5.9 373.5 C 9.4 382.5, 16.3 393.6, 23.7 402.3 C 32.3 412.2, 47.2 424.4, 58.8 431 C 69.3 437, 77.6 441.1, 86.5 444.5 C 88.8 445.4, 91.2 446.3, 91.8 446.5 C 94.7 447.8, 106.2 451.3, 114.5 453.5 C 117 454.1, 124.4 455.8, 126.8 456.2 C 134.4 457.6, 143.1 459, 147.3 459.5 C 150 459.8, 154.1 460.3, 156.3 460.5 C 164 461.4, 183.9 462.2, 190.8 461.8 C 206.1 461, 219.9 460, 223.8 459.3 C 224.6 459.2, 227.1 458.8, 229.3 458.5 C 231.5 458.2, 234.4 457.7, 235.8 457.4 C 237.1 457.2, 239.5 456.7, 241 456.4 C 248.9 454.9, 252.5 454.1, 261.8 451.5 C 296.8 441.6, 326.2 424.2, 345.3 402.2 C 352.7 393.7, 359.4 382.9, 363.1 373.5 C 363.4 372.8, 363.8 371.9, 364.1 371.4 C 364.3 370.9, 364.5 370.1, 364.5 369.5 C 364.5 369, 364.7 368.4, 364.9 368.3 C 365.2 368.1, 365.5 367.4, 365.7 366.6 C 365.8 365.9, 366.2 364.4, 366.5 363.3 C 367.4 360, 368.5 353.4, 368.5 351.4 C 368.5 350.4, 368.7 349.4, 369 349.3 C 369.3 349.1, 369.5 344.2, 369.5 336.2 C 369.5 327.8, 369.3 323.5, 369 323.8 C 368.7 323.9, 368.5 323.3, 368.5 322.3 C 368.5 320.2, 366.9 313.9, 365.4 310 C 364.3 307.3, 363.8 306.2, 361.5 302.3 C 357 294.5, 348.3 286.6, 340 282.6 C 334.2 279.9, 332.1 279.2, 325.5 277.9 C 322.9 277.4, 49.5 276.8, 48.3 277.3 M 0.2 336.8 C 0.2 343.9, 0.3 346.8, 0.4 343.1 C 0.5 339.4, 0.5 333.6, 0.4 330.1 C 0.3 326.6, 0.2 329.6, 0.2 336.8"/></svg>',
};
// Owner: "the icon fades in and out when tapped not static and selector
// doesn't disappear." The selector BOX is pure CSS off .navitem.active and
// needs no help here -- it stays put. This is only for the ICON's tap
// tap signal animation: put the class on when a thumb lands,
// take it off when the animation ends so it can replay.
//
// Bound on the BAR, not on each of the six items -- one listener instead of
// six, and it keeps working no matter how the items are re-rendered.
// pointerdown rather than click, so the box appears the instant a thumb
// lands rather than after the tap completes.
var _navTapHooked = false;
// Owner: "l also want when l tap on the product card it fades in then out,
// but no action just it is animation but no action should be there on
// triggering buy."
//
// One delegated listener on #pageHost rather than a handler per card: the
// catalog re-renders whenever products load or refresh, and per-card
// handlers would have to be re-attached every time.
//
// The card deliberately has NO onclick. Buying stays behind the Buy Now
// button alone, and this listener bails out the moment the tap came from
// that button (or any other control), so the acknowledgement and the
// purchase can never be confused for one another.
var _cardTapHooked = false;
function hookProductCardTap(){
  if (_cardTapHooked) return;
  const host = $('pageHost');
  if (!host) return;
  _cardTapHooked = true;
  host.addEventListener('pointerdown', e => {
    if (!e.target.closest) return;
    // A tap on Buy Now is a purchase, not a card acknowledgement -- let it
    // through untouched rather than animating the whole card under it.
    if (e.target.closest('button, a, input, select, textarea')) return;
    const card = e.target.closest('.p-card');
    if (!card) return;
    // Re-adding a class already present does not restart a CSS animation
    // (same reason hookNavTapBox() forces a reflow).
    card.classList.remove('card-tap');
    void card.offsetWidth;
    card.classList.add('card-tap');
  }, { passive: true });
  host.addEventListener('animationend', e => {
    // Must name the CURRENT keyframes. It read 'cardTapFade' while the
    // animation was renamed to cardTapBounce, and the failure is silent in
    // the worst way: the first tap animates, the class is never taken off,
    // and every tap after that does nothing at all.
    if (e.animationName === 'cardTapBounce' && e.target.classList)
      e.target.classList.remove('card-tap');
  });
}
function hookNavTapBox(){
  if (_navTapHooked) return;
  const nav = document.querySelector('.bottom-nav');
  if (!nav) return;
  _navTapHooked = true;
  nav.addEventListener('pointerdown', e => {
    const btn = e.target.closest && e.target.closest('.navitem');
    if (!btn) return;
    // Re-adding a class that is ALREADY on the element does not restart a
    // CSS animation, so tapping the same tab twice in a row would do
    // nothing the second time. Take it off and force a reflow to replay it.
    btn.classList.remove('nav-tap');
    void btn.offsetWidth;
    btn.classList.add('nav-tap');
  }, { passive: true });
  // Clean the class off once it has played, so the next tap is a fresh run
  // and nothing is left holding a finished animation.
  nav.addEventListener('animationend', e => {
    if (e.animationName === 'navTapSignal' || e.animationName === 'ckRipple') {
      // The animation is on the <img> INSIDE the item, so the event target
      // is the image -- the class to clear is on its .navitem ancestor.
      const btn = e.target.closest && e.target.closest('.navitem');
      if (btn) btn.classList.remove('nav-tap');
    }
  });
}
function updateNavIcons(){
  // Installed from here because this runs on every showPage() -- by the
  // first one the bar is definitely in the DOM, and the guard above makes
  // every later call free.
  hookNavTapBox();
  // Same reasoning, same lifecycle: #pageHost is in the DOM by the first
  // showPage(), and the hook's own guard makes every later call free.
  hookProductCardTap();
  document.querySelectorAll('.navitem').forEach(btn => {
    const key = btn.dataset.nav;
    const active = key === STATE.page;
    const slot = btn.querySelector('.nav-ic');
    // Only written once -- reassigning the same markup on every navigation
    // would restart the SVG in some engines and, more to the point, is
    // simply unnecessary work on every single tab switch.
    // Stamp the slot so an installed page which receives an updated supplied
    // icon replaces its old markup once, without re-writing it on every tab.
    if (slot && slot.dataset.personalcareNavIcon !== key) {
      slot.innerHTML = NAV_ICON_SVG[key] || '';
      slot.dataset.personalcareNavIcon = key;
    }
    btn.classList.toggle('active', active);
  });
}
// Keeps balances/team stats quietly current while the app just sits open --
// no navigation needed to see fresh numbers. Started once per page-enter
// (idempotent -- always clears any prior timer first) and checks
// STATE.page on every tick rather than tracking which page started it, so
// it naturally follows the user across tabs without needing to be
// restarted per-page. Only ever patches specific numeric fields in place
// (never a full page rebuild) so it can't disturb the activity ticker, the
// chest-swing animation, plan countdowns, or whichever team level/tab the
// member currently has open.
// ── THE LIVE LOOP ──
//
// Owner: "make sure that the app always listens to every content and updates
// quickly without reloads ... l want every data to be loaded up quickly every
// seconds, no reloads."
//
// A NOTE ON FIREBASE LISTENERS, because he asked for those by name: they are
// not available to this data. Firebase here is Auth only -- who you are. Every
// figure in the app (balances, plans, records, team, messages, settings) lives
// in MongoDB behind personalcare-server, so there is no Firestore document to attach onSnapshot
// to. The equivalent behaviour without rebuilding the backend is this: a short
// poll that repaints IN PLACE. Nothing reloads, nothing navigates, and the
// member cannot tell the difference. (A genuine server push would be SSE from
// personalcare-server off a Mongo change stream -- a real option, and a much bigger
// change than this.)
//
// What it does, and the reasons each part is not optional:
//  * ONE timer for the whole app, following STATE.page and the open sheet on
//    every tick rather than being restarted per screen.
//  * setTimeout chained, not setInterval: a fixed interval cannot back off, and
//    a stalled request under setInterval stacks up more of the same request.
//  * PAUSED while the app is hidden. This was the old loop's real fault -- it
//    kept hitting the backend from a phone in a pocket, all night. It kicks
//    immediately on return, so coming back to the app shows fresh figures at
//    once rather than after a wait.
//  * Repaints only when the data ACTUALLY CHANGED (liveChanged below). A list
//    rebuilt on every tick would reset scroll position and restart the reveal
//    animation -- which is precisely the "reload" feeling he does not want.
//  * Reads only. No money endpoint is ever called from here.
// _liveGen invalidates work already in flight. A tick that is sitting on an
// await when the member signs out would otherwise come back, reschedule itself
// and keep polling a session that no longer exists.
var _liveTimer = null, _liveBusy = false, _liveDelay = 0, _liveSigs = {}, _liveGen = 0;
// Database reads are the scarce thing on the hosted database (500 operations a second in all), and a Home tick used to cost
// three reads (balance, then the list of products owned, which is two). The balance still follows the member every second,
// but the heavier lists are re-read only when something that can change them has happened: the balance moved (a payout, a
// deposit, a purchase all move it) or their own short beat has elapsed (an admin giving a product or sending a message does
// not move the balance). Nothing else about what is shown changes.
var LIVE_LIST_MS = 8000, LIVE_FEED_MS = 4000, _liveSeenAt = {}, _liveAccountMoved = false;
function liveDue(key, ms, force){
  const now = Date.now();
  if (force || !_liveSeenAt[key] || now - _liveSeenAt[key] >= ms) { _liveSeenAt[key] = now; return true; }
  return false;
}
// Owner: "let it poll every 1 second, we have a VPS KVM1 and MongoDB flex" --
// was 5000/floored-at-2000. The 2s floor's own reasoning (phone battery/radio
// wake-ups, not server cost) still genuinely applies at 1s -- it is simply a
// tradeoff the owner chose to accept now that the infra behind it is real.
// Team/settings deliberately were NOT sped up to match -- see their own
// comments below; neither needs per-second freshness, and hammering them at
// 1Hz would burn battery for zero perceptible benefit.
var LIVE_MS = 1000, LIVE_MAX_MS = 60000;
// Team stats get their own, slower beat -- see the note at their fetch.
var LIVE_TEAM_MS = 30000, _liveTeamAt = 0;
// Settings get their own slower beat too -- see the note at their fetch.
var LIVE_SETTINGS_MS = 30000, _liveSettingsAt = 0;
// Tunable from the backend without shipping an app build. Floored at 1s:
// below that the phone spends more time on radio wake-ups than on anything a
// member would notice, and server.js's own livePollLimiter/livePollIpLimiter
// (see their comment there) are sized for exactly this floor, not faster.
function livePollMs(){
  const s = Number((STATE.settings || {}).livePollMs);
  return Math.max(1000, Number.isFinite(s) && s > 0 ? s : LIVE_MS);
}
// True the first time it sees a given payload, and whenever it changes after
// that. Keyed per feed, so one busy feed cannot suppress another.
function liveChanged(key, value){
  const s = JSON.stringify(value);
  if (_liveSigs[key] === s) return false;
  _liveSigs[key] = s;
  return true;
}
function stopLiveRefresh(){
  _liveGen++;
  clearTimeout(_liveTimer); _liveTimer = null; _liveBusy = false;
  STATE.wheel = null; _wheelAt = 0; _td.cfg = null; _td.cfgAt = 0; try { if (_td.open) tdLeave(true); duelFabSync(); } catch (_) {}
  _liveDelay = 0; _liveSigs = {}; _liveTeamAt = 0; _liveSettingsAt = 0; _liveSeenAt = {}; _liveAccountMoved = false;
}
function scheduleLive(gen, ms){
  clearTimeout(_liveTimer);
  _liveTimer = setTimeout(() => liveTick(gen), ms);
}
async function liveTick(gen){
  if (gen !== _liveGen) return;              // stopped, or restarted under us
  if (document.hidden || _liveBusy) { scheduleLive(gen, livePollMs()); return; }
  _liveBusy = true;
  let ok = true;
  try {
    ok = await liveRefreshVisible();
  } catch (_) {
    ok = false;
  }
  _liveBusy = false;
  if (gen !== _liveGen) return;              // signed out while that was in flight
  // Steady cadence while the backend is answering; exponential backoff while it
  // is not, so a sleeping Render instance is not hammered awake by a phone that
  // has been left open on one screen.
  _liveDelay = ok ? livePollMs() : Math.min(LIVE_MAX_MS, Math.max(livePollMs(), _liveDelay || 0) * 2);
  scheduleLive(gen, _liveDelay);
}
// Everything the member can currently see, and nothing else. Each branch
// re-checks what is on screen AFTER its await -- a tick that started on Home
// must not paint into Team because the member moved while it was in flight.
async function liveRefreshVisible(){
  const sheet = _openSheetTitle;
  let ok = true;
  // The wallet figure follows the member everywhere, so it is refreshed on
  // every tick regardless of screen -- it is the number they care about most,
  // and it is one small read.
  const acc = await api('/account');
  if (acc.status === 'success') {
    STATE.account = acc.account;
    _liveAccountMoved = false;
    if (liveChanged('account', acc.account)) {
      _liveAccountMoved = true;
      // patchHomeBalances() writes only the specific figures and no-ops on a
      // page that has none, so it is safe on every screen -- and unlike
      // renderAccount() it cannot reset the member's scroll position, which
      // would read as the reload he does not want.
      patchHomeBalances();
    }
  } else ok = false;
  // A spin may have been earned since (an invited member's first purchase): look again now and then, only while the icon is on screen.
  if (STATE.page === 'home' && !sheet && Date.now() - _wheelAt > 25000) loadWheelStatus().catch(() => {});

  // Owner: "the app still serves the old data, so can't you make when it
  // loads up without even reloading or restarting app." Settings (fees,
  // minimums, brand name, the announcement, support contacts, the OTP
  // toggle, product availability flags, and everything else an admin can
  // change) were never part of this loop at all -- STATE.settings was
  // fetched once at boot and held forever, so an admin change only ever
  // reached an already-open session after a manual reload. Its own slower
  // beat, like team stats right below: these change rarely (an admin
  // action), not every few seconds, and every sheet that actually reads a
  // setting (Deposit, Withdraw, Wallet, ...) already re-reads
  // STATE.settings fresh at the moment it opens -- so simply keeping this
  // object current is enough to fix them, no repaint needed there. Brand
  // name is the one thing shown continuously on screen, so that alone gets
  // a targeted patch, same non-disruptive pattern as patchHomeBalances()
  // above -- never a full re-render, which would reset scroll position and
  // read as the reload he does not want.
  if (Date.now() - _liveSettingsAt >= LIVE_SETTINGS_MS) {
    _liveSettingsAt = Date.now();
    const sr = await api('/public/settings');
    if (sr.status === 'success') {
      const changed = liveChanged('settings', sr.settings);
      STATE.settings = sr.settings || {};
      if (changed) applyBrandName();
    } else { _liveSettingsAt = 0; ok = false; }
  }

  // An open sheet is what the member is actually looking at, so it wins over
  // the page behind it.
  if (sheet === 'Balance Record') {
    if (!liveDue('tx', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const r = await api('/transactions');
    if (r.status === 'success' && _openSheetTitle === 'Balance Record') {
      STATE.transactions = r.transactions;
      STATE.transactionsTruncated = !!r.truncated;
      if (liveChanged('tx', r.transactions)) renderStatement();
    } else if (r.status !== 'success') ok = false;
    return ok;
  }
  if (sheet === 'Messages') {
    if (!liveDue('messages', LIVE_FEED_MS, _liveAccountMoved)) return ok;
    const r = await api('/messages');
    if (r.status === 'success' && _openSheetTitle === 'Messages') {
      STATE.messages = r.messages;
      if (liveChanged('messages', r.messages)) { renderMessagesList(); updateMessageBadge(); }
    } else if (r.status !== 'success') ok = false;
    return ok;
  }

  if (STATE.page === 'home' && !sheet) {
    if (!liveDue('inv', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const [pr, r] = await Promise.all([api('/public/products'), api('/investments')]);
    if (r.status === 'success' && Array.isArray(r.investments)) {
      STATE.investments = r.investments;
      _investmentsLoadFailed = false;
    } else ok = false;
    // The product list on Home follows the admin's changes (price, order, switched off) without the member reloading.
    if (pr.status === 'success') {
      STATE.products = pr.products;
      if (!_openSheetTitle && STATE.page === 'home' && liveChanged('products', pr.products) && $('homeProducts')) {
        // The same list as the page itself: only the products of the tab that is open (Hourly income or Locking).
        const list = homeTabProducts();
        $('homeProducts').innerHTML = list.length ? list.map(vProductCardHtml).join('') : '<div class="v-empty">NO DATA</div>';
        startProductCountdowns();
      }
    } else ok = false;
  } else if (STATE.page === 'assets') {
    if (!liveDue('inv', LIVE_LIST_MS, _liveAccountMoved)) return ok;
    const [pr, ir] = await Promise.all([api('/public/products'), api('/investments')]);
    if (pr.status === 'success') STATE.products = pr.products; else ok = false;
    if (ir.status === 'success') {
      STATE.investments = ir.investments;
      _investmentsLoadFailed = false;
    } else ok = false;
    if (!_openSheetTitle && STATE.page === 'assets') {
      const changedProducts = pr.status === 'success' && liveChanged('products', pr.products);
      const changedInvestments = ir.status === 'success' && liveChanged('investments', ir.investments);
      if (changedProducts || changedInvestments) paintAssets();
    }
  } else if (STATE.page === 'network') {
    if (Date.now() - _liveTeamAt >= LIVE_TEAM_MS) {
      _liveTeamAt = Date.now();
      const r = await api('/team/stats');
      if (r.status === 'success' && STATE.page === 'network' && !_openSheetTitle) {
        STATE.teamStats = r;
        if (liveChanged('team', r)) { _teamMembersAt = {}; paintNetwork(); } // someone joined or changed: refetch the lists too
      } else if (r.status !== 'success') { _liveTeamAt = 0; ok = false; }
    }
  }
  return ok;
}
function startLiveRefresh(){
  _liveGen++;
  _liveDelay = livePollMs();
  scheduleLive(_liveGen, _liveDelay);
}
// Coming back to the app refreshes it at once. Without this the member stares
// at whatever was on screen when they left until the next tick, which is the
// single most visible way a polled app feels stale.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && _liveTimer) { _liveDelay = livePollMs(); scheduleLive(_liveGen, 0); }
});
window.navigatePage = function(name){
  dismissNotify();
  if (STATE.page === name && !document.querySelector('.sheet-bg.show,#msgDetailBg.show,#depStatusBg.show')) return;
  return showPage(name);
};
window.showPage = async function(name){
  ckExpectLoad();
  // The page being left, captured before STATE.page is overwritten below --
  // maybeAnnounceAfterHomeNav() needs to know what tab a member is arriving
  // at Home FROM (Assets/Network/Account), not just that they landed on it.
  const prevPage = STATE.page;
  // The bottom bar now stays visible over sheets (Deposit, Withdraw, Wallet
  // and the rest), so a tab can be tapped while one is open. Close it first,
  // otherwise the new tab paints underneath a sheet that is still covering
  // it and the app looks frozen.
  //
  // The message detail is its OWN overlay, not a sheet, and it is the only
  // other one that stops above the bottom bar (`bottom:var(--nav-h)`, same as
  // .sheet-bg) -- so the nav is tappable through it and the tap did nothing.
  // Owner: "when in this message and you tap nav icons, the message screen
  // still persists to go away unless you click on X mark."
  //
  // The recharge status page (.pay-page) is a full-screen task state with
  // the bottom nav hidden while it is open. Keep its teardown here anyway so
  // any programmatic tab change also dismisses the overlay cleanly.
  //
  // Unlike the other two it owns NO history entry (openDepositStatusModal
  // does not pushState), so it must not be counted in `spent` below --
  // retiring an entry it never pushed would walk the member off the app's
  // first entry and drop them out of the app.
  //
  // Closing the page does NOT stop the poll, deliberately: a payment is still
  // in flight at the provider, pollDepositStatus() keeps running and still
  // refreshes Records when it settles.
  //
  // Other overlays cover the full viewport too, so a tab change cannot be
  // triggered from underneath them.
  //
  // Both overlays own a history entry, and they must be unwound with ONE
  // history call: two history.back()s in a single tick is the exact race this
  // file has already been bitten by (see openManualPayOverlay's note on a
  // pushState racing a still-pending back). So closeSheet is told to leave
  // history alone and a single go(-n) retires both entries, firing one
  // popstate that finds everything already closed and does nothing.
  const detailOpen = !!($('msgDetailBg') && $('msgDetailBg').classList.contains('show'));
  const sheetOpen = !!document.querySelector('.sheet-bg.show');
  const payOpen = !!($('depStatusBg') && $('depStatusBg').classList.contains('show'));
  if (detailOpen) $('msgDetailBg').classList.remove('show');
  if (payOpen) {
    $('depStatusBg').classList.remove('show');
    document.body.classList.remove('deposit-status-open');
    unlockBodyScroll();
  }
  // Owner: "some notifies take long to go away even when you've clicked in
  // another category, it still keep showing." notify()'s own 3.6s timer only
  // ever gets reset by ANOTHER notify() call -- switching tabs never touched
  // it, so a toast that fired moments before a tab tap rode out its full
  // remaining time floating over whatever screen the member had already
  // moved on to. Torn down here alongside the other overlays this same
  // function already tears down on a tab change. Deliberately NOT routed
  // through closeNotify(): that fires the pending onClose callback (e.g. the
  // insufficient-balance toast's "send them to Deposit"), and a member
  // tapping a different tab is not acknowledging the toast -- it must not
  // ALSO force a navigation neither the toast nor the tap asked for.
  dismissNotify();
  if (sheetOpen && typeof closeSheet === 'function') closeSheet({ navigating: true, keepHistory: true });
  // payOpen is deliberately absent from this count -- it pushes no history
  // entry, so including it would retire someone else's.
  const spent = (detailOpen ? 1 : 0) + (sheetOpen ? 1 : 0);
  if (spent) history.go(-spent);
  if (name === 'products') name = 'home';
  else if (name === 'catalog') name = 'assets';
  else if (name === 'team' || name === 'referral') { name = 'network'; }
  // Daily income is always the first view of Home and of Income: coming from another tab never keeps Daily wage.
  if (name === 'home' && prevPage !== 'home') STATE.homeTab = 'income';
  if (name === 'assets' && prevPage !== 'assets') STATE.incomeTab = 'income';
  STATE.page = name;
  window.scrollTo(0, 0);   // every tab opens at its top, not wherever the previous one was scrolled
  updateNavIcons();
  wheelFabSync();
  if (name === 'home') {
    // Deliberately NOT awaited: renderHome() does its own account/investments
    // refresh (a real network round trip even on a cache-hit repaint), and
    // the announcement decision below depends only on STATE.settings, not on
    // that data at all -- awaiting it first would add a real, needless delay
    // before the dialog could ever show. paintHome()'s synchronous portion
    // still runs in this same tick either way (everything in renderHome()
    // before its own first `await` executes before control returns here), so
    // Home's paint ordering is unaffected -- only the announcement's own
    // timing depends on this not being awaited.
    renderHome();
    maybeAnnounceAfterHomeNav(prevPage);
  }
  else if (name === 'assets') await renderAssets();
  else if (name === 'network') await renderNetwork();
  else if (name === 'share') await renderShare();
  else if (name === 'account') await renderAccount();
  startLiveRefresh();
};
// Announcement dialog, reintroduced (owner: "we are going to introduce
// announcement dialog, so it will have channel and email buttons shaking
// and glowing, the cancel X sign will be top right... it opens from middle
// as usual and also just like mechanism of the previous app's clicking back to
// home stimulates it"). Was removed entirely in an earlier round (see
// personalcare/CLAUDE.md's "Design system" section) -- maybeShowAnnouncement() was
// deliberately kept as a no-op rather than deleted specifically so
// maybeAnnounceAfterSheet()'s five call sites never needed touching either
// time; this round just gives it a real body again. Content (annTitle/
// annBody) and the WhatsApp/email CTAs (whatsappGroup/supportEmail) reuse
// the exact same admin settings and rendering pattern openSupportSheet()
// already established -- one set of contact fields, two places they show.
window.closeAnnouncement = function(){
  const bg = $('annBg');
  if (bg) { if (bg.classList.contains('show')) dlgClosed(); bg.classList.remove('show'); }
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};
// The announcement is one portrait picture (uploaded in the admin panel) with
// Join Channel and Close under it. Join Channel opens the Telegram group link,
// or the WhatsApp group link when no Telegram group is set.
// The announcement waits for the loading box to finish, then appears straight away.
var _annPending = false;
function maybeShowAnnouncement(){
  if (_annPending) return;
  _annPending = true;
  const go = () => {
    if (_ckLoadCount > 0 || _ckLoadHideTimer || Date.now() < _ckLoadUntil) { setTimeout(go, 120); return; }
    let tries = 0;
    const fire = () => {
      // The dialog is built from the settings (minimum withdrawal, fee, hours): wait for them instead of showing "UGX 0 / 0%" after a slow or failed first read.
      if (!(STATE.settings && STATE.settings.minWithdraw != null)) { if (++tries < 40) { setTimeout(fire, 500); return; } _annPending = false; return; }
      _annPending = false; if (!isAnyOverlayOpen()) showAnnouncementNow();
    };
    if (_artLanded) fire(); else startArtwork().then(fire);   // the banner picture is fetched behind the loading screen: wait for it so the dialog opens whole
  };
  go();
}
function showAnnouncementNow(){
  const s = STATE.settings || {};
  const bg = $('annBg'), sheet = $('annSheet');
  if (!bg || !sheet) return;
  const link = s.telegramGroup || s.whatsappGroup || '';
  // Nothing is written by hand: the lines come from the settings the admin already controls (withdrawal hours, minimum withdrawal, fee).
  const money = n => cur() + ' ' + Number(n || 0).toLocaleString('en-US');
  const hours = s.withdrawWindowEnabled && s.withdrawOpenFrom && s.withdrawOpenTo ? s.withdrawOpenFrom + '\u2013' + s.withdrawOpenTo : '24 hours';
  const rows = [
    'Daily income, daily withdrawal',
    'Earnings every hour',
    'Withdrawal hours: ' + hours,
    'Minimum withdrawal: ' + money(s.minWithdraw),
    'Taxes and fees: ' + (Number(s.withdrawFeePct) || 0) + '%'
  ];
  if (weekendFeeSet(s)) rows.push('Weekend fee (Saturday and Sunday): ' + Number(s.weekendFeePct) + '%');
  const title = 'Welcome to the ' + brandName() + ' App';
  const para = 'Official customer service will never proactively ask for your password or screenshots of your deposits; please remain vigilant.';
  sheet.className = 'ann-sheet ck-ann';
  sheet.innerHTML = `
    <button class="ck-ann-x" type="button" aria-label="Close" onclick="closeAnnouncement()"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.7" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    <div class="ck-ann-in">
    ${STATE.announcementImage ? (link ? `<a class="ck-ann-bn" href="${esc(link)}" target="_blank" rel="noopener" onclick="closeAnnouncement()"><img class="ck-ann-img" src="${esc(STATE.announcementImage)}" alt=""></a>` : `<img class="ck-ann-img" src="${esc(STATE.announcementImage)}" alt="">`) : ''}
    <h2 class="ck-ann-h">${esc(title)}</h2>
    <div class="ck-ann-t">${rows.map(r => `<div>${esc(r)}</div>`).join('')}</div>
    <p class="ck-ann-p">${esc(para)}</p>
    ${link ? `<a class="ck-ann-join" href="${esc(link)}" target="_blank" rel="noopener" onclick="closeAnnouncement()"><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M21.6 3.2 2.9 10.4c-.9.35-.9 1.1-.15 1.35l4.7 1.5 1.8 5.5c.2.6.75.75 1.2.3l2.6-2.4 4.6 3.4c.85.5 1.5.25 1.7-.8l3-15.1c.3-1.2-.45-1.7-1.5-1.3ZM8.6 12.9l10.3-6.5c.5-.3.95-.15.55.2l-8.5 7.7-.35 3.7-2-5.1Z"/></svg>Join Group</a>` : ''}
    </div>`;
  bg.classList.add('show');
  lockBodyScroll(); dlgOpened();
}

// ── HOME ──
// Cache-first: a page revisit paints instantly from whatever STATE already
// holds (no network wait, no loading affordance needed), then a background
// fetch quietly brings it up to date. `patchHomeBalances()` updates just the
// 3 money figures in place afterward (and on a standing timer via
// startLiveRefresh()) without rebuilding the page -- rebuilding would tear
// down and restart the ticker/chest-swing animations every few seconds.
async function renderHome(){
  const hadInvestments = Array.isArray(STATE.investments);
  const shownProducts = homeSignature();
  const hadProductList = !!STATE.products;
  paintHome();
  const [accR, invR, prR] = await Promise.all([ api('/account'), api('/investments'), api('/public/products') ]);
  if (accR.status === 'success') STATE.account = accR.account;
  if (prR.status === 'success' && Array.isArray(prR.products)) STATE.products = prR.products;
  else if (!STATE.products) STATE.products = [];
  if (invR.status === 'success' && Array.isArray(invR.investments)) {
    STATE.investments = invR.investments;
    _investmentsLoadFailed = false;
  } else if (!hadInvestments) {
    _investmentsLoadFailed = true;
  }
  if (STATE.page !== 'home') return; // navigated away while awaiting
  // Repaint only when the catalog really changed: a rebuild restarts the
  // banner carousel, the ticker and the Buy glow and throws away the scroll position.
  if (homeSignature() !== shownProducts || !hadProductList) paintHome();
  // The envelope button's unread dot. Fetched once per Home entry, AFTER
  // the paint (never blocking it) and patched in place via
  // updateMessageBadge() so it can't tear down the ticker/chest animation.
  const msgR = await api('/messages');
  if (msgR.status === 'success') STATE.messages = msgR.messages;
  if (STATE.page === 'home') updateMessageBadge();
}
// The Home banner has two states: an admin-set still image, or the built-in
// striped fallback with the brand tagline. (The admin-uploadable video
// banner was removed entirely -- owner: "video banner remove it" -- along
// with the preload-during-boot wait it needed, which was costing up to 4s
// of the loading screen on a first open after every upload.)
function homeBannerInnerHtml(st){
  if (STATE.homeBanner) return `<img src="${esc(STATE.homeBanner)}" alt="" onerror="this.style.display='none'">`;
  return `<div class="hb-stripes"></div>`;
}
// ── HOME BANNER CAROUSEL (owner: "those slide images will be uploaded
// from admin panel") ──
// Only kicks in when there is more than one image to actually rotate
// between -- a single image renders exactly as it always has (no dots,
// nothing to cycle). Slide 1 is STATE.homeBanner (the original, pre-
// carousel slot); slides 2/3 are the banner2/banner3 admin uploads.
function homeCarouselSlides(){
  const slides = [STATE.homeBanner].concat(STATE.homeSlides2n3 || []).filter(Boolean);
  return slides.length > 1 ? slides : null;
}
function homeBannerBlockHtml(st){
  const slides = homeCarouselSlides();
  if (!slides) return `<div class="home-banner">${homeBannerInnerHtml(st)}</div>`;
  return `<div class="home-banner" id="homeCarouselTrack"><div class="hb-fade-stack">
    <img class="hb-fade-current" src="${esc(slides[0])}" alt="">
    <img class="hb-fade-next" src="${esc(slides[1])}" alt="">
  </div><div class="hb-bars"><i class="on"></i><i></i></div></div>`;
}
var _homeCarouselTimer = null;
var _homeCarouselIdx = 0;
// Self-terminating on the next tick once Home's own DOM nodes are gone --
// same idiom this file already uses for the check-in countdown and the
// Lucky Wheel timer, so navigating away never leaves this ticking
// against a detached node.
// The banner slides one way, forever. It must also survive the member leaving the app and coming back: a hidden page does not run animation
// frames and delays timers, so a half-finished slide used to be left stuck. Every slide therefore carries a token; leaving or returning (or
// starting again) cancels the old one and puts the banner back at rest on the slide it was showing.
var _hcToken = 0, _hcBusy = false;
function hcRest(slides){
  const wrap = document.getElementById('homeCarouselTrack');
  const stack = wrap && wrap.querySelector('.hb-fade-stack');
  const cur = stack && stack.querySelector('.hb-fade-current'), nxt = stack && stack.querySelector('.hb-fade-next');
  if (!stack || !cur || !nxt) return false;
  _hcToken++; _hcBusy = false;
  stack.classList.add('hb-fade-reset'); stack.classList.remove('hb-crossfading');
  cur.src = slides[_homeCarouselIdx]; nxt.src = slides[(_homeCarouselIdx + 1) % slides.length];
  void stack.offsetWidth;
  stack.classList.remove('hb-fade-reset');
  wrap.querySelectorAll('.hb-bars i').forEach((b, i) => b.classList.toggle('on', i === _homeCarouselIdx));
  return true;
}
function hcStep(slides){
  const wrap = document.getElementById('homeCarouselTrack');
  const stack = wrap && wrap.querySelector('.hb-fade-stack');
  const nxt = stack && stack.querySelector('.hb-fade-next');
  if (!stack || !nxt) { clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; return; }
  if (document.hidden || _hcBusy) return;
  const token = ++_hcToken, nextIdx = (_homeCarouselIdx + 1) % slides.length;
  _hcBusy = true;
  const go = () => {
    if (token !== _hcToken) return;
    if (document.hidden) { _hcBusy = false; return; }
    nxt.src = slides[nextIdx];
    wrap.querySelectorAll('.hb-bars i').forEach((b, i) => b.classList.toggle('on', i === nextIdx));
    void stack.offsetWidth;
    stack.classList.add('hb-crossfading');
    setTimeout(() => {
      if (token !== _hcToken) return;
      _homeCarouselIdx = nextIdx;
      hcRest(slides);
    }, 800);
  };
  const pre = new Image(); let started = false;
  const once = () => { if (started) return; started = true; go(); };
  pre.onload = once; pre.onerror = once; pre.src = slides[nextIdx];
  setTimeout(once, 2500);
}
document.addEventListener('visibilitychange', () => {
  const slides = homeCarouselSlides();
  if (slides && document.getElementById('homeCarouselTrack')) hcRest(slides);
});
function startHomeCarousel(){
  if (_homeCarouselTimer) { clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; }
  const slides = homeCarouselSlides();
  if (!slides) return;
  _homeCarouselIdx = 0; _hcToken++; _hcBusy = false;
  _homeCarouselTimer = setInterval(() => hcStep(slides), Math.min(60000, Math.max(2000, (Number((STATE.settings || {}).bannerSlideSeconds) || 5) * 1000)));
}
// An asset picture is shown whole, in its own shape (nothing cropped). A portrait picture sits in
// the left column; a square or wide one goes across the top of the card with the figures below.
function vFitCard(img){
  const card = img.closest('.v-card');
  if (!card || !img.naturalWidth || !img.naturalHeight) return;
  const r = img.naturalWidth / img.naturalHeight;
  card.classList.toggle('v-flat', r > 0.85);
  // A portrait picture gets a column just wide enough for its own shape at the card's usual 200 px
  // height (a 2:3 photo -> 133 px), never narrower than the standard 112.5 px or wider than 150 px.
  if (r <= 0.85) card.style.setProperty('--img-w', Math.round(Math.min(150, Math.max(112.5, 200 * r)) * 10) / 10 + 'px');
  else card.style.removeProperty('--img-w');
}
function vNoPicture(img, initial){
  const frame = img.parentNode;
  if (frame && frame.classList) frame.classList.remove('has-img', 'v-fence');
  const card = img.closest('.v-card'); if (card) card.classList.remove('v-flat');
  img.outerHTML = '<span class="v-glyph">' + initial + '</span>';
}
window.vFitCard = vFitCard; window.vNoPicture = vNoPicture;
function vOwnedCount(key){ return (STATE.investments || []).filter(i => i.tierKey === key).length; }
function homeSignature(){ return JSON.stringify(STATE.products || []) + '|' + (STATE.investments || []).map(i => i.tierKey).join(','); }
// One figure row of a product card: always one line, label then value, the same size and weight for every row and every amount.
function ckRow(label, value){ return `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`; }
function vProductCardHtml(p){
  const { cycle, daily, expected } = planFigures(p);
  const img = p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" onerror="this.remove()">`
    : '';
  const limit = Number(p.buyLimit) || 0;
  return `
  <article class="v-card">
    <div class="v-card-b">
      <div class="v-card-img${p.image ? ' has-img' : ''}">${img}${limit > 0 ? `<em class="v-badge">Times ${vOwnedCount(p.key)}/${limit}</em>` : ''}<span class="v-pname">${esc(p.name || '')}</span></div>
      <dl class="v-rows${[ckMoney(p.price), ckMoney(daily), ckMoney(expected)].some(v => v.length > 11) ? ' tight' : ''}">
        ${ckRow('Price', ckMoney(p.price))}
        ${ckRow('Daily profit', ckMoney(daily))}
        ${ckRow('Days', String(cycle))}
        ${ckRow('Total return', ckMoney(expected))}
      </dl>
    </div>
    <div class="v-card-f">${vBuyHtml(p)}</div>
  </article>`;
}
// The Buy button keeps every state productCtaHtml() had (open, coming soon,
// ticking countdown); only the markup is new. A closed product is a plain
// disabled button, the glow is for the one that can be bought.
function vBuyHtml(p){
  const limit = Number(p.buyLimit) || 0;
  // At the purchase limit the button looks the same as any other; tapping it says so (the server refuses a purchase over the limit as well).
  if (limit > 0 && vOwnedCount(p.key) >= limit) return `<button class="v-buy" type="button" onclick="notify('Investment Limit...')"><span>Buy now</span></button>`;
  const open = p.isOpen !== false && !p.comingSoon;
  if (open) return `<button class="v-buy" onclick="openInvestConfirm('${esc(p.key)}',this)"><span>Buy now</span></button>`;
  const at = Number(p.opensAt) || 0;
  // Not `disabled`: a disabled button swallows the tap, and the owner's screen
  // shows the "Coming soon, please wait" dialog when it is tapped.
  if (!at || p.openMode === 'soon' || p.comingSoon) return '<button class="v-buy v-soon" onclick="notify(\'Coming soon, please wait\')"><span>Coming soon</span></button>';
  return `<button class="v-buy v-soon" onclick="notify('Coming soon, please wait')" data-opens-at="${at}">Coming soon in ${fmtCountdown(at - ckNow())}</button>`;
}
function vBannerHtml(){
  const st = STATE.settings || {};
  return STATE.homeBanner || homeCarouselSlides()
    ? homeBannerBlockHtml(st)
    : '<div class="home-banner v-banner-empty"></div>';
}
var CK_ICONS = {
  // The Home quick buttons, traced from the owner's screenshots (white shapes on the coloured circles).
  get deposit(){ return '<svg viewBox="0 0 72 72" width="39" height="39" aria-hidden="true"><circle cx="36" cy="36" r="21.5" fill="#fff"/><text x="36" y="40.6" text-anchor="middle" font-size="13" font-weight="700" fill="#34c878" font-family="Roboto,Arial,sans-serif">' + esc(cur()) + '</text></svg>'; },
  bonus: '<svg viewBox="0 0 72 72" width="39" height="39" aria-hidden="true"><g fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><rect x="20" y="32" width="32" height="21" rx="2"/><rect x="17" y="25" width="38" height="7" rx="2"/><path d="M36 25v28"/><path d="M36 25c-2-8-10-9-10-4.5 0 3 5.5 4.5 10 4.5zM36 25c2-8 10-9 10-4.5 0 3-5.5 4.5-10 4.5z"/></g></svg>',
  withdraw: '<svg viewBox="0 0 72 72" width="39.0" height="39.0" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M50.1 54.5C49.6 54.3 49.3 53.6 49.1 51.8C48.9 49.9 49.2 50.1 44.5 50.0C40.1 49.9 39.9 49.9 39.1 49.3C38.3 48.7 38.2 48.5 38.2 47.4C38.2 45.1 38.8 44.8 44.4 44.7C47.2 44.7 48.1 44.7 48.4 44.6C48.8 44.4 49.0 44.0 49.2 42.4C49.4 40.5 49.4 40.5 49.7 40.2C50.3 39.6 50.9 39.8 52.5 41.3C53.6 42.2 56.8 45.9 57.2 46.5C57.5 47.1 57.5 47.3 57.0 48.4C56.7 49.3 56.7 49.3 54.5 51.4C52.5 53.5 51.6 54.2 50.8 54.6C50.4 54.7 50.5 54.7 50.1 54.5ZM18.6 50.4C18.2 50.3 17.2 50.0 16.7 49.7C16.3 49.5 15.3 48.2 15.2 47.7C15.0 47.2 14.9 35.3 15.1 33.2C15.2 31.3 15.3 31.0 16.0 30.7C16.7 30.5 51.9 30.4 53.1 30.7C54.6 31.1 54.7 31.3 54.7 34.2C54.8 36.4 54.6 37.7 54.2 38.0C54.1 38.2 53.5 38.0 52.9 37.5C52.7 37.3 52.2 37.1 51.9 37.0C51.6 36.9 51.2 36.7 51.0 36.6C50.7 36.4 50.2 36.3 49.8 36.5C49.7 36.6 49.4 36.7 49.1 36.7C48.5 36.7 48.2 36.9 47.6 37.6C46.8 38.6 46.3 39.4 46.1 40.1C45.7 41.6 45.5 41.7 41.3 41.9C39.2 41.9 38.1 42.0 37.7 42.3C36.8 42.7 36.1 43.3 35.7 43.9C35.0 44.8 35.0 45.1 35.0 47.5C34.9 50.3 35.0 50.2 32.8 50.4C31.4 50.5 19.3 50.5 18.6 50.4ZM27.9 45.7C28.6 45.6 28.8 45.6 29.5 45.2C30.5 44.6 30.6 44.5 30.3 43.7C29.6 42.2 29.8 42.2 25.4 42.3C22.9 42.3 21.7 42.3 21.4 42.4C20.5 42.7 19.7 43.9 20.0 44.6C20.2 45.0 21.1 45.6 21.8 45.7C22.4 45.8 26.8 45.8 27.9 45.7ZM16.9 24.4C15.3 24.3 15.2 24.1 15.2 21.7C15.2 19.7 15.1 19.8 16.1 18.9C17.8 17.4 16.2 17.6 34.3 17.5C49.7 17.5 50.2 17.5 50.9 17.7C51.3 17.8 51.9 17.9 52.1 17.9C52.7 18.0 53.0 18.2 53.7 19.0C54.3 19.5 54.3 19.6 54.5 20.5C54.8 21.9 54.7 23.9 54.2 24.2C53.7 24.5 51.6 24.5 34.8 24.5C25.5 24.5 17.5 24.4 16.9 24.4Z"/></svg>',
  service: '<svg viewBox="0 0 72 72" width="39.0" height="39.0" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M33.6 57.8C32.7 57.4 32.6 57.4 32.2 57.4C31.8 57.5 31.6 57.4 31.1 57.2C30.8 57.1 30.4 56.9 30.2 56.8C29.9 56.7 29.5 56.4 29.0 55.9C28.3 55.2 28.1 55.1 27.6 55.0C27.0 54.8 26.9 54.7 26.1 54.0C25.2 53.0 23.6 50.7 23.3 49.8C22.8 47.9 21.6 46.3 20.5 46.0C20.0 45.9 19.6 45.7 19.4 45.5C19.2 45.3 18.9 45.0 18.7 44.9C18.2 44.6 18.2 44.6 17.7 43.1C17.1 41.2 17.1 41.0 17.9 40.1C18.2 39.7 18.4 39.4 18.4 39.3C18.4 39.2 18.4 38.1 18.4 36.8C18.4 34.7 18.4 34.5 18.6 34.0C18.7 33.7 18.9 32.9 19.0 32.1C19.2 31.0 19.3 30.7 19.6 30.2C19.8 29.9 20.0 29.6 20.0 29.5C20.0 29.4 20.1 29.2 20.2 29.1C20.3 28.9 20.4 28.5 20.4 28.1C20.5 27.5 20.5 27.5 21.2 26.7C21.7 26.3 22.0 25.9 22.0 25.8C22.0 25.7 22.2 25.5 22.5 25.2C22.7 24.9 23.0 24.5 23.1 24.3C23.2 24.1 23.6 23.8 24.0 23.5C24.3 23.3 24.8 22.8 25.1 22.6C25.4 22.3 25.8 22.1 26.1 22.0C26.3 21.9 26.7 21.6 26.9 21.5C27.1 21.3 27.4 21.1 27.7 21.0C28.3 20.7 28.9 20.0 29.0 19.4C29.2 18.8 29.3 18.7 30.5 17.5C31.8 16.2 32.0 16.1 32.9 16.0C33.3 15.9 33.5 15.8 33.9 15.5C34.3 15.2 34.4 15.2 35.2 15.1C36.5 15.0 37.3 15.1 37.8 15.2C38.0 15.3 38.5 15.4 38.8 15.4C39.3 15.4 39.5 15.5 39.8 15.7C40.0 15.8 40.4 16.0 40.7 16.1C41.4 16.3 42.5 17.3 43.1 18.3C43.4 18.7 43.7 19.2 43.8 19.5C44.0 19.7 44.4 20.3 44.8 20.7C45.4 21.4 45.4 21.4 45.9 21.4C46.4 21.4 46.4 21.4 47.6 22.6C48.3 23.2 49.0 23.9 49.3 24.0C49.5 24.2 49.8 24.5 50.0 24.8C50.2 25.1 50.7 25.6 51.0 25.9C51.7 26.7 51.8 26.9 52.0 27.8C52.1 28.2 52.3 28.7 52.5 28.9C52.8 29.3 53.2 30.5 53.7 31.8C54.0 32.8 54.1 34.1 54.2 36.4C54.2 38.7 54.2 38.7 54.5 39.0C54.7 39.1 54.9 39.8 55.1 40.3C55.3 40.9 55.6 41.5 55.6 41.8C55.9 42.4 55.8 43.0 55.5 43.4C55.4 43.6 55.2 44.0 55.0 44.3C54.9 44.6 54.7 44.9 54.5 44.9C54.4 45.0 54.1 45.3 53.9 45.5C53.5 45.8 53.3 46.0 52.5 46.2C51.4 46.6 51.0 46.9 50.8 47.6C50.7 48.1 50.1 49.4 49.6 50.2C49.5 50.4 49.2 51.0 49.0 51.5C48.2 53.1 46.1 55.0 43.9 56.0C43.5 56.2 43.0 56.4 42.9 56.5C42.7 56.6 42.3 56.8 42.0 57.0C41.6 57.1 41.2 57.3 41.1 57.4C40.7 57.7 39.7 57.8 36.6 57.9C34.5 57.9 33.9 57.9 33.6 57.8ZM38.1 56.3C38.4 56.3 38.9 56.2 39.2 56.2C40.2 56.2 41.4 55.9 42.1 55.5C42.5 55.3 43.0 55.0 43.3 54.9C44.3 54.5 45.4 53.7 46.5 52.4C47.2 51.8 47.7 51.2 47.7 51.1C47.9 50.9 48.4 49.4 48.5 49.1C48.5 48.7 48.3 48.7 48.1 49.0C48.0 49.2 47.8 49.3 47.7 49.4C47.5 49.5 46.9 49.9 46.4 50.3C45.7 50.7 45.3 50.9 44.9 51.0C44.4 51.0 44.3 51.1 44.1 51.4C43.8 51.9 42.9 52.3 42.4 52.0C41.9 51.7 42.3 51.2 43.3 50.9C43.7 50.8 44.1 50.6 44.3 50.5C44.5 50.3 44.8 50.1 45.1 50.1C45.6 49.9 45.7 49.8 45.9 49.5C46.1 49.1 47.1 48.3 47.7 48.1C47.9 48.0 48.0 47.9 48.2 47.4C48.3 47.2 48.5 46.8 48.6 46.7C48.7 46.6 48.9 46.4 49.0 46.3C49.1 46.1 49.3 45.7 49.5 45.4C50.0 44.8 50.1 44.3 49.9 43.3C49.8 42.6 49.8 42.5 49.2 41.9C48.8 41.6 48.3 41.2 48.0 41.0C47.8 40.8 47.4 40.6 47.3 40.4C47.0 40.1 45.8 39.7 45.0 39.6C44.7 39.6 44.3 39.5 44.1 39.3C43.8 39.1 43.6 39.0 43.0 39.0C42.5 38.9 42.0 38.8 41.8 38.7C41.5 38.6 41.3 38.5 41.0 38.6C40.7 38.6 40.5 38.6 40.1 38.3C39.9 38.1 39.6 38.0 39.6 38.0C39.2 38.0 37.9 37.7 37.6 37.6C37.5 37.5 37.2 37.2 36.9 37.0C36.6 36.6 36.3 36.4 35.8 36.3C35.5 36.2 35.0 35.9 34.8 35.7C34.5 35.6 34.1 35.2 33.8 35.1C33.6 34.9 33.2 34.6 33.1 34.4C33.0 34.3 32.7 34.1 32.5 33.9C32.4 33.8 32.1 33.5 31.9 33.2C31.6 32.7 31.2 32.5 30.8 32.5C30.4 32.6 29.3 33.8 29.1 34.3C29.0 34.5 28.7 34.9 28.6 35.1C28.4 35.3 28.1 35.7 27.9 36.0C27.4 36.7 26.4 37.7 25.8 38.0C25.5 38.2 25.3 38.4 25.2 38.5C25.1 38.6 24.8 38.8 24.5 39.0C23.3 39.6 23.0 40.0 23.0 41.5C23.0 42.1 23.1 42.8 23.1 43.2C23.2 43.6 23.3 44.1 23.2 44.7C23.2 45.5 23.2 45.5 23.5 46.0C23.7 46.4 23.8 46.6 23.8 47.1C23.8 47.7 24.1 48.5 24.4 49.0C24.5 49.2 24.7 49.6 24.9 50.0C25.9 52.2 27.6 54.0 29.0 54.4C29.3 54.5 29.6 54.7 30.0 55.0C30.6 55.6 31.2 55.9 32.3 56.0C32.6 56.1 32.9 56.2 33.1 56.3C33.4 56.6 33.5 56.6 35.5 56.5C37.0 56.5 37.8 56.4 38.1 56.3ZM36.1 54.2C35.8 54.1 35.5 53.9 35.4 53.9C35.1 53.9 34.5 52.8 34.7 52.5C34.8 52.3 35.9 51.8 36.6 51.5C37.1 51.4 37.1 51.4 37.7 51.7C38.3 52.0 38.4 52.0 39.5 52.0C40.5 52.0 40.7 52.0 40.9 52.2C41.2 52.5 41.0 52.6 40.2 52.8C39.2 53.1 38.9 53.2 38.5 53.6C38.0 53.9 37.3 54.3 36.9 54.5C36.7 54.6 36.5 54.5 36.1 54.2Z"/></svg>',
  group: '<svg viewBox="0 0 72 72" width="39.0" height="39.0" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M31.2 55.5C31.1 55.3 31.1 53.5 31.2 49.8C31.3 47.2 31.3 47.2 31.6 46.2C32.0 45.1 32.0 45.1 33.4 43.7C34.1 42.9 34.8 42.1 35.0 41.8C35.1 41.6 35.4 41.3 35.6 41.1C35.8 40.9 36.0 40.5 36.1 40.3C36.2 40.0 36.5 39.6 37.5 38.6C38.2 37.8 38.8 37.0 39.0 36.8C39.2 36.5 39.4 36.2 39.6 36.1C39.8 36.0 39.9 35.7 40.1 35.3C40.2 34.8 40.3 34.6 41.5 33.5C42.2 32.7 42.9 32.0 43.0 31.8C43.1 31.6 43.3 31.3 43.5 31.1C43.7 30.9 44.0 30.5 44.1 30.2C44.3 29.8 44.5 29.5 45.3 28.7C46.3 27.7 46.7 27.2 47.0 26.6C47.0 26.4 47.3 26.2 47.4 26.1C47.6 26.0 47.8 25.8 47.8 25.7C48.0 25.1 47.4 25.0 47.1 25.6C47.0 25.8 46.8 26.1 46.6 26.1C46.1 26.4 45.3 27.0 44.3 28.0C43.7 28.6 43.2 29.1 43.1 29.1C43.0 29.1 41.9 30.2 40.6 31.4C39.3 32.7 38.1 33.9 37.9 34.0C37.7 34.0 37.1 34.5 36.6 35.0C36.2 35.5 35.4 36.2 35.0 36.4C34.7 36.7 33.9 37.3 33.5 37.8C33.0 38.3 32.4 38.9 32.1 39.0C31.9 39.2 30.7 40.3 29.4 41.5C28.2 42.7 27.1 43.8 27.0 43.8C26.5 44.0 25.9 43.8 25.6 43.5C25.4 43.3 25.0 43.1 24.7 43.0C24.5 43.0 24.1 42.8 23.9 42.7C23.7 42.6 23.4 42.5 23.0 42.5C22.4 42.5 22.4 42.5 22.0 42.0C21.6 41.5 21.6 41.5 21.1 41.5C20.6 41.5 20.5 41.5 20.2 41.2C20.1 41.0 19.9 40.8 19.8 40.7C19.6 40.6 19.5 40.5 19.1 40.5C18.6 40.5 18.5 40.4 18.0 40.1C17.3 39.6 17.2 39.4 17.9 39.0C18.2 38.8 18.7 38.4 18.9 38.3C19.2 38.1 19.6 37.8 19.9 37.6C20.1 37.4 20.6 37.2 21.0 37.0C21.3 36.9 21.8 36.7 21.9 36.6C22.1 36.4 22.4 36.2 22.7 36.1C22.9 36.0 23.3 35.8 23.5 35.6C23.7 35.4 24.1 35.1 24.4 35.1C24.7 35.0 25.0 34.8 25.2 34.5C25.5 34.2 25.7 34.1 26.0 34.0C26.3 33.9 26.7 33.7 27.0 33.5C27.3 33.3 27.7 33.1 28.0 33.0C28.2 33.0 28.6 32.7 28.8 32.6C29.0 32.4 29.4 32.1 29.6 32.0C29.9 31.9 30.3 31.6 30.5 31.5C30.8 31.3 31.1 31.0 31.3 30.9C31.5 30.9 31.8 30.6 32.0 30.5C32.3 30.3 32.7 30.1 33.0 30.0C33.3 29.9 33.7 29.7 33.9 29.6C34.1 29.4 34.4 29.2 34.7 29.1C34.9 29.0 35.3 28.7 35.5 28.5C35.8 28.3 36.1 28.0 36.3 27.9C36.5 27.9 36.8 27.6 37.0 27.5C37.3 27.3 37.7 27.1 38.0 27.0C38.3 26.9 38.8 26.7 39.1 26.5C39.4 26.3 39.7 26.1 39.7 26.1C39.7 26.1 40.0 25.9 40.4 25.7C40.7 25.4 41.1 25.1 41.4 25.0C41.7 24.9 42.0 24.8 42.2 24.5C42.3 24.3 42.6 24.2 42.9 24.0C43.2 24.0 43.7 23.7 44.0 23.5C44.2 23.4 44.7 23.1 44.9 23.1C45.2 23.0 45.6 22.8 45.8 22.5C46.1 22.3 46.5 22.0 46.7 22.0C47.0 21.9 47.4 21.6 47.6 21.5C47.8 21.3 48.2 21.0 48.4 20.9C48.6 20.8 49.0 20.6 49.1 20.4C49.3 20.3 49.7 20.1 50.0 20.0C50.3 20.0 50.7 19.8 50.9 19.6C51.1 19.4 51.5 19.2 51.7 19.1C52.0 19.0 52.4 18.7 52.6 18.4C53.1 18.0 53.6 17.9 53.8 18.1C54.0 18.4 53.9 19.9 53.7 20.6C53.7 20.9 53.6 21.5 53.5 22.0C53.5 22.5 53.3 23.0 53.2 23.2C53.1 23.5 53.0 24.1 53.0 24.9C52.9 25.6 52.8 26.3 52.7 26.8C52.5 27.3 52.5 27.7 52.4 28.6C52.4 29.4 52.4 29.9 52.3 30.2C52.1 30.5 52.0 31.1 52.0 31.9C51.9 32.7 51.8 33.4 51.7 33.8C51.6 34.2 51.5 34.7 51.5 35.0C51.5 35.4 51.4 35.7 51.4 35.8C51.3 36.0 51.2 36.4 51.0 38.9C51.0 39.6 50.8 40.4 50.7 40.6C50.7 40.8 50.5 41.4 50.5 41.9C50.4 42.4 50.3 43.0 50.2 43.2C50.1 43.5 50.0 44.2 50.0 45.0C49.9 45.8 49.8 46.4 49.7 46.8C49.5 47.3 49.5 47.7 49.5 48.5C49.5 49.3 49.5 49.6 49.3 50.2C49.1 50.7 49.0 51.2 49.0 51.7C49.0 52.9 48.4 53.3 47.6 52.5C47.3 52.3 47.0 52.1 46.7 52.0C46.5 51.9 46.1 51.8 45.9 51.7C45.7 51.6 45.3 51.5 45.0 51.5C44.7 51.5 44.4 51.4 44.2 51.3C43.9 51.1 43.6 51.0 43.3 50.9C43.1 50.9 42.7 50.6 42.5 50.5C42.2 50.3 41.8 50.0 41.5 50.0C41.2 49.9 40.8 49.7 40.6 49.5C40.4 49.4 40.1 49.2 39.9 49.1C39.7 49.0 39.3 48.9 39.0 48.7C38.7 48.6 38.4 48.5 38.3 48.5C37.8 48.5 36.4 49.7 35.9 50.5C35.9 50.7 35.6 51.0 35.4 51.3C35.2 51.5 35.0 51.8 34.9 52.0C34.8 52.1 34.2 52.8 33.5 53.4C32.9 54.1 32.2 54.7 32.1 54.9C31.8 55.6 31.5 55.8 31.2 55.5Z"/></svg>',
};
function openGroupLink(){
  const s = STATE.settings || {};
  const link = s.telegramGroup || s.whatsappGroup || s.telegramChannel || '';
  if (link) { try { window.open(link, '_blank', 'noopener'); } catch (_) { location.href = link; } }
  else notify('The group link has not been set yet.');
}
window.openGroupLink = openGroupLink;
// Service goes straight to the customer-service link the admin set (no dialog in between).
// ── LUCKY WHEEL (Home): the spinning wheel icon, and the page it opens. The prizes come from the server (Admin > Settings > Lucky Wheel; the chances never
// leave the server), and the server rolls: the wheel only animates to the section it was told. The centre shows the profile picture the owner uploaded.
var _wheelAt = 0, _wheelSpinning = false, _wheelAngle = 0, _wheelUid = 0;
// ── LUCKY WHEEL SOUND (made in the phone with the Web Audio API: no sound file to download) ──
// A whoosh as the wheel is released, a click every time a section edge knocks the pointer (the clicks come fast, then slow down with the wheel), and a chime when it stops:
// a rising run of notes for a prize, a soft low pair for no prize. The audio is switched on by the tap on SPIN (phones only allow sound after a tap); no audio support = silence.
var _whAudio = null, _whLastTick = 0;
function whAudioCtx(){
  try {
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null;
    if (!_whAudio) _whAudio = new AC();
    if (_whAudio.state === 'suspended') _whAudio.resume();
    return _whAudio;
  } catch (_) { return null; }
}
function whTone(c, freq, at, len, vol, type, glideTo){
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, at);
  if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, at + len);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.012, len / 4)); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  o.connect(g); g.connect(c.destination); o.start(at); o.stop(at + len + 0.02);
}
function whTick(){
  try {
    const c = whAudioCtx(), now = performance.now(); if (!c || now - _whLastTick < 28) return;
    _whLastTick = now; whTone(c, 1500 + Math.random() * 260, c.currentTime, 0.06, 0.22, 'triangle', 850);
  } catch (_) {}
}
function whWhoosh(){
  try {
    const c = whAudioCtx(); if (!c) return;
    const len = 0.75, buf = c.createBuffer(1, Math.floor(c.sampleRate * len), c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime;
    src.buffer = buf; f.type = 'bandpass'; f.Q.value = 1.1; f.frequency.setValueAtTime(260, t); f.frequency.exponentialRampToValueAtTime(2200, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.18); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    src.connect(f); f.connect(g); g.connect(c.destination); src.start(t); src.stop(t + len);
  } catch (_) {}
}
function whResultSound(won){
  try {
    const c = whAudioCtx(); if (!c) return; const t = c.currentTime;
    if (won) { [523.25, 659.25, 783.99, 1046.5].forEach(function(f, i){ whTone(c, f, t + i * 0.11, 0.55, 0.28, 'sine'); whTone(c, f * 2, t + i * 0.11, 0.35, 0.08, 'triangle'); }); whTone(c, 1318.5, t + 0.5, 0.9, 0.2, 'sine'); }
    else { whTone(c, 392, t, 0.4, 0.22, 'triangle'); whTone(c, 293.66, t + 0.22, 0.6, 0.22, 'triangle'); }
  } catch (_) {}
}
function wheelHubImg(){ return STATE.profileLogo || STATE.brandLogo || (API_BASE + '/public/app-icon-192.png'); }
function wheelPrizeText(v){
  v = Number(v) || 0;
  return v > 0 ? v.toLocaleString('en-US') : 'Try again';
}
// The disc as an SVG: black rim with bolts, ten blue and white sections, the prize on each. `labels:false` is the small icon.
function wheelSvg(slices, opts){
  opts = opts || {};
  const n = slices.length || 10, cx = 150, cy = 150, R = 128, id = 'wh' + (++_wheelUid);
  const P = (deg, r) => { const a = (deg - 90) * Math.PI / 180; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  let segs = '', txt = '', bolts = '';
  for (let i = 0; i < n; i++) {
    const a0 = i * 360 / n, a1 = (i + 1) * 360 / n, c = (a0 + a1) / 2, p0 = P(a0, R), p1 = P(a1, R), blue = i % 2 === 0;
    segs += `<path d="M${cx} ${cy}L${p0[0].toFixed(2)} ${p0[1].toFixed(2)}A${R} ${R} 0 0 1 ${p1[0].toFixed(2)} ${p1[1].toFixed(2)}Z" fill="url(#${id}${blue ? 'b' : 'w'})" stroke="#0b1a45" stroke-width="1.4"/>`;
    if (opts.labels !== false) {
      const t = wheelPrizeText(slices[i]), shown = t === 'Try again' ? wheelWord(t) : t, fs = t === 'Try again' ? (shown.length > 10 ? 8.5 : 11) : (t.length <= 4 ? 21 : t.length <= 6 ? 17 : t.length <= 8 ? 13.5 : 11);
      // Every prize reads the right way up when the wheel is at rest: on the right half the words run from the middle out to the rim, on the left half
      // from the rim in to the middle (turned half a turn), so none is upside down.
      const flip = c > 180, tf = flip ? c - 90 + 180 : c - 90, x = flip ? -(R - 12) : R - 12;
      txt += `<text transform="translate(${cx} ${cy}) rotate(${tf.toFixed(2)})" x="${x}" y="${(fs * 0.35).toFixed(2)}" text-anchor="${flip ? 'start' : 'end'}" font-family="Inter,Roboto,Arial,sans-serif" font-weight="800" font-size="${fs}" fill="${blue ? '#fff' : '#00329d'}" stroke="${blue ? 'rgba(0,20,80,.35)' : 'rgba(255,255,255,0)'}" stroke-width=".6" data-no-i18n>${esc(shown)}</text>`;
    }
    const b = P(a0, 138); bolts += `<circle cx="${b[0].toFixed(2)}" cy="${b[1].toFixed(2)}" r="4.2" fill="url(#${id}c)" stroke="#555" stroke-width=".6"/>`;
  }
  return `<svg viewBox="0 0 300 300" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>
    <radialGradient id="${id}b" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#2f6df0"/><stop offset=".55" stop-color="#0a4fd6"/><stop offset="1" stop-color="#00329d"/></radialGradient>
    <radialGradient id="${id}w" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#f4f7ff"/><stop offset="1" stop-color="#dfe7fb"/></radialGradient>
    <radialGradient id="${id}c" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff"/><stop offset=".5" stop-color="#cfd5df"/><stop offset="1" stop-color="#7c8493"/></radialGradient>
    <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3f4d"/><stop offset=".5" stop-color="#0c0e14"/><stop offset="1" stop-color="#2a2e3a"/></linearGradient></defs>
    <circle cx="150" cy="150" r="148" fill="url(#${id}r)"/><circle cx="150" cy="150" r="131.5" fill="#0b1a45"/>${segs}${txt}
    <circle cx="150" cy="150" r="129" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.2"/>${bolts}
    <circle cx="150" cy="150" r="49" fill="#0b1a45"/><circle cx="150" cy="150" r="45" fill="#fff" stroke="#00329d" stroke-width="3.5"/></svg>`;
}
function wheelPointerSvg(){
  return `<svg viewBox="0 0 48 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs><linearGradient id="whpg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff6a5a"/><stop offset=".55" stop-color="#e0263a"/><stop offset="1" stop-color="#9c0f24"/></linearGradient></defs>
    <path d="M24 62C24 62 5 35 5 21A19 19 0 0 1 43 21C43 35 24 62 24 62Z" fill="url(#whpg)" stroke="#fff" stroke-width="2.6" stroke-linejoin="round"/><circle cx="24" cy="21" r="8" fill="#fff"/><circle cx="24" cy="21" r="4" fill="#e0263a"/></svg>`;
}
function ensureWheelFab(){
  let f = document.getElementById('wheelFab');
  if (f) return f;
  const app = $('app'); if (!app) return null;
  f = document.createElement('button');
  f.id = 'wheelFab'; f.type = 'button'; f.className = 'wh-fab'; f.style.display = 'none'; f.setAttribute('aria-label', 'Lucky Wheel');
  f.onclick = () => openWheelSheet();
  f.innerHTML = `<span class="wh-fab-disc"></span><span class="wh-fab-hub"><img alt="" decoding="async"></span><span class="wh-fab-pin">${wheelPointerSvg()}</span><b class="wh-fab-badge" style="display:none"></b>`;
  app.appendChild(f);
  return f;
}
function wheelFabSync(){
  try { duelFabSync(); } catch (_) {}
  const w = STATE.wheel, f = ensureWheelFab(); if (!f) return;
  const show = !!(w && w.enabled && STATE.page === 'home');
  f.style.display = show ? '' : 'none';
  if (!w || !w.enabled) return;
  const disc = f.querySelector('.wh-fab-disc'), key = (w.slices || []).join(',');
  if (disc && disc.dataset.k !== key) { disc.innerHTML = wheelSvg(w.slices && w.slices.length ? w.slices : new Array(10).fill(0), { labels: false }); disc.dataset.k = key; }
  const img = f.querySelector('.wh-fab-hub img'), src = wheelHubImg();
  if (img && img.getAttribute('src') !== src) img.setAttribute('src', src);
  const b = f.querySelector('.wh-fab-badge'), n = Number(w.spins) || 0;
  b.style.display = n > 0 ? '' : 'none'; b.textContent = n > 99 ? '99+' : String(n);
  f.classList.toggle('has', n > 0);
}
async function loadWheelStatus(){
  _wheelAt = Date.now();
  const r = await api('/wheel/status', { quiet: true });
  if (r.stale) return null;
  if (r.status === 'success') { STATE.wheel = { enabled: !!r.enabled, spins: Number(r.spins) || 0, slices: r.slices || [], perLocked: r.perLocked, perInvite: r.perInvite, perDay: r.perDay }; }
  else if (!STATE.wheel) STATE.wheel = { enabled: false, spins: 0, slices: [] };
  wheelFabSync();
  // the page may already be open (it opens from the icon's own numbers): bring it up to date, and redraw the wheel only if the owner changed a prize
  const disc = $('whDisc'), cur = STATE.wheel;
  if (disc && cur && cur.enabled && !_wheelSpinning) {
    const k = (cur.slices || []).join(',');
    if (disc.dataset.k !== k && cur.slices && cur.slices.length) { disc.innerHTML = wheelSvg(cur.slices); disc.dataset.k = k; }
    wheelBtnSync();
  }
  return STATE.wheel;
}
window.loadWheelStatus = loadWheelStatus;
window.openWheelSheet = async function(){
  if (_wheelSpinning) return;
  // Opens at once from what the icon already knows (it is only on screen while the wheel is on); the numbers are refreshed underneath a moment later.
  let w = STATE.wheel;
  if (!w || !w.enabled) {
    w = await loadWheelStatus();
    if (!w || !w.enabled) { notify('The Lucky Wheel is not available right now.'); return; }
  } else loadWheelStatus().catch(() => {});
  _wheelAngle = 0;
  openSheet('Lucky Wheel', `<div class="wh-wrap">
    ${ckHero(STATE.spinHero, 'ck-hero-spin')}
    <div class="wh-card">
      <button type="button" class="wh-rules-btn" onclick="openWheelRules()" aria-label="Rules"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M9 13h6M9 17h4"/></svg><span>Rules</span></button>
      <div class="wh-stage" id="whStage">
        <div class="wh-disc" id="whDisc" data-k="${esc((w.slices || []).join(','))}">${wheelSvg(w.slices)}</div>
        <div class="wh-gloss"></div>
        <div class="wh-hub"><img alt="" src="${esc(wheelHubImg())}" decoding="async"></div>
        <div class="wh-pointer" id="whPointer">${wheelPointerSvg()}</div>
      </div>
      <div class="wh-count"><span>Spins left</span> <b id="whLeft" data-no-i18n>${esc(w.spins)}</b></div>
      <button type="button" class="wh-btn" id="whBtn" onclick="spinWheel()"></button>
    </div>
  </div>`);
  $('sheetBg').classList.add('ck-wheel-page');
  wheelBtnSync();
};
// Both dialogs use the app's own "Prompt" card (the one that opens when you tap Buy now): white, square-ish corners, the title in black, the words in grey,
// flat blue text buttons under a thin line.
function wheelPrompt(title, bodyHtml, okLabel, extraCls){
  $('confirmSheet').innerHTML = `
    <h3>${esc(title)}</h3>
    <div class="ck-prompt-msg wh-p-body ${extraCls || ''}">${bodyHtml}</div>
    <div class="ck-prompt-btns one"><button type="button" class="ck-prompt-ok" onclick="closeConfirm()">${esc(okLabel || 'OK')}</button></div>`;
  $('confirmSheet').classList.add('ck-prompt');
  $('confirmBg').classList.add('show');
  lockBodyScroll(); dlgOpened();
}
window.openWheelRules = function(){
  const w = STATE.wheel || {}, prizes = [...new Set((w.slices || []).map(Number))].sort((a, b) => a - b);
  wheelPrompt('Rules', `
    <h4>How to get spins</h4>
    ${Number(w.perDay) > 0 ? `<div class="wh-p-row"><p><b>Every day:</b> <span>${esc(w.perDay)}</span> free spin(s), given at 00:00.</p></div>` : ''}
    <div class="wh-p-row"><p><b>1.</b> Buy a Locking product: <span>${esc(w.perLocked)}</span> spin(s) for every one you buy.</p><button type="button" onclick="closeConfirm();wheelGoLocking()">Locking</button></div>
    <div class="wh-p-row"><p><b>2.</b> Invite a friend: <span>${esc(w.perInvite)}</span> spin(s) when a friend you invited makes their first purchase.</p><button type="button" onclick="closeConfirm();wheelGoShare()">Invite</button></div>
    <h4>How it works</h4>
    <p>Tap SPIN. The wheel stops on a prize chosen at random; every section has its own chance, so the big prizes come up less often.</p>
    <p>A prize is added to your wallet at once and shows in your records as a Lucky Wheel prize.</p>
    <p>A "Try again" section pays nothing, and the spin is used.</p>
    <p>Spins do not run out of time. The oldest spin is used first.</p>
    ${prizes.length ? `<h4>Prizes on the wheel</h4><p class="wh-p-prizes" data-no-i18n>${prizes.map(v => esc(wheelPrizeText(v))).join(' &nbsp;·&nbsp; ')}</p>` : ''}`, 'OK', 'wh-p-rules');
};
// The 'Try again' label sits inside a no-translate group (prize figures must never change), so it is translated here by hand.
function wheelWord(w){ try { return String(t(w)); } catch (_) { return w; } }
function wheelBtnSync(){
  const b = $('whBtn'); if (!b) return;
  const n = Number((STATE.wheel || {}).spins) || 0;
  b.disabled = _wheelSpinning || n < 1;
  b.textContent = _wheelSpinning ? 'Spinning…' : (n < 1 ? 'No spins left' : 'SPIN');
  const l = $('whLeft'); if (l) l.textContent = String(n);
}
window.wheelGoLocking = function(){ closeSheet(); STATE.homeTab = 'wage'; showPage('home'); };
window.wheelGoShare = function(){ closeSheet(); navigatePage('share'); };
window.spinWheel = async function(){
  if (_wheelSpinning) return;
  const w = STATE.wheel; if (!w || !(w.spins > 0)) return;
  whAudioCtx();   // switched on by this tap (phones only allow sound after one)
  _wheelSpinning = true; wheelBtnSync();
  const r = await post('/wheel/spin', {});
  if (r.stale) { _wheelSpinning = false; return; }
  if (r.status !== 'success') {
    _wheelSpinning = false;
    if (r.code === 'NO_SPINS') { STATE.wheel.spins = 0; wheelFabSync(); }
    wheelBtnSync(); notify(r.message || 'The spin could not be completed. Please try again.'); return;
  }
  const n = (r.slices || w.slices).length || 10, seg = 360 / n, disc = $('whDisc');
  // The section under the pointer (12 o'clock) after turning by A is the one whose middle sits at -A. Land on a random spot inside the winning section.
  const jitter = (Math.random() - 0.5) * seg * 0.62, centre = r.index * seg + seg / 2;
  const base = _wheelAngle - (_wheelAngle % 360);
  _wheelAngle = base + 360 * 6 + (360 - centre - jitter);
  if (!disc) { _wheelSpinning = false; finishSpin(r); return; }
  whWhoosh();
  disc.style.transition = 'transform 5.4s cubic-bezier(.1,.62,.05,1)';
  disc.style.transform = `rotate(${_wheelAngle}deg)`;
  const ptr = $('whPointer');
  let done = false, lastSeg = -1, raf = 0;
  // The pointer is knocked by every section edge that passes it (a real wheel's flapper), read from the disc's actual angle each frame.
  const watch = () => {
    if (done) return;
    if (!disc.isConnected) { end(); return; }   // the page was closed while it turned: the result is still delivered
    const m = new DOMMatrix(getComputedStyle(disc).transform), deg = (Math.atan2(m.b, m.a) * 180 / Math.PI + 360) % 360, seg = Math.floor((((360 - deg) % 360)) / seg0);
    if (lastSeg !== -1 && seg !== lastSeg && ptr) {
      try { ptr.animate([{ transform: 'translateX(-50%) rotate(-17deg)' }, { transform: 'translateX(-50%) rotate(3deg)', offset: .55 }, { transform: 'translateX(-50%) rotate(0deg)' }], { duration: 130, easing: 'ease-out' }); } catch (_) {}
      whTick();
      try { if (navigator.vibrate && performance.now() - t0 > 2500) navigator.vibrate(6); } catch (_) {}
    }
    lastSeg = seg; raf = requestAnimationFrame(watch);
  };
  const seg0 = seg, t0 = performance.now();
  raf = requestAnimationFrame(watch);
  const end = () => { if (done) return; done = true; cancelAnimationFrame(raf); _wheelSpinning = false; finishSpin(r); };
  disc.addEventListener('transitionend', end, { once: true });
  setTimeout(end, 5900);
};
function finishSpin(r){
  if (STATE.account && Number.isFinite(Number(r.walletBalance))) { STATE.account.walletBalance = r.walletBalance; try { patchHomeBalances(); } catch (_) {} }
  if (STATE.wheel) { STATE.wheel.spins = Number(r.spins) || 0; }
  wheelFabSync(); wheelBtnSync();
  const prize = Number(r.reward) || 0;
  whResultSound(prize > 0);
  if (!$('whDisc')) { if (prize > 0) ckSuccessToast(cur() + ' ' + prize.toLocaleString('en-US') + ' added to your wallet'); return; }   // the page was closed while it turned
  if (prize > 0) wheelPrompt('Congratulations', `You won<span class="wh-p-amt" data-no-i18n>${esc(cur())} ${esc(prize.toLocaleString('en-US'))}</span>It has been added to your wallet.`, 'OK');
  else wheelPrompt('Lucky Wheel', 'No prize this time.<br>Try again with your next spin.', 'OK');
}
// ── BONUS (Home): team bonuses the owner adds in Admin > Settings > Team bonuses. Progress is what the whole team has recharged; reaching a target lets the
// member claim its reward once (the server re-checks everything). Every amount is written in the country's own currency (cur(), Br here).
var _bonusSeq = 0;
window.openBonusSheet = function(){
  openSheet('Bonus', `<div class="bn-wrap">
    <div class="bn-banner">Invite friends to join by sharing investment links, complete cumulative tasks and receive high rewards</div>
    <div id="bnList"></div>
  </div>`);
  $('sheetBg').classList.add('ck-dep-page', 'ck-bonus-page');
  loadBonuses();
};
async function loadBonuses(){
  const seq = ++_bonusSeq, box = $('bnList'); if (!box) return;
  const r = await api('/bonus/list');
  if (seq !== _bonusSeq || r.stale || !$('bnList')) return;
  if (r.status !== 'success') { $('bnList').innerHTML = '<div class="v-empty" onclick="loadBonuses()">Could not load the bonuses</div>'; return; }
  $('bnList').innerHTML = r.bonuses.length ? r.bonuses.map(bonusCardHtml).join('') : '<div class="v-empty">NO DATA</div>';
}
window.loadBonuses = loadBonuses;
function bonusCardHtml(b){
  const nf = v => Number(v).toLocaleString('en-US'), money = cur() + ' ' + nf(b.reward);
  const action = b.claimed ? '<div class="bn-prog bn-done">Claimed</div>'
    : b.achieved ? `<button type="button" class="bn-claim" onclick="claimBonus('${esc(b.id)}',this)">Claim</button>`
    : `<div class="bn-prog" data-no-i18n>${esc(nf(b.current))} / ${esc(nf(b.target))}</div>`;
  return `<div class="bn-card">
    <div class="bn-amt" data-no-i18n>${esc(nf(b.reward))}</div>
    <div class="bn-body">
      <div class="bn-row"><b class="bn-title"><span>Team Bonus</span><span data-no-i18n>-${esc(b.n)}</span></b><button type="button" class="bn-share" onclick="navigatePage('share')">Share</button></div>
      <div class="bn-sub"><span>Complete tasks to earn</span> <b data-no-i18n>${esc(money)}</b></div>
      ${action}
    </div>
  </div>`;
}
window.claimBonus = async function(id, btn){
  if (!btn || btn.disabled) return;
  btn.disabled = true; const label = btn.textContent; btn.textContent = '…';
  const r = await post('/bonus/claim', { id });
  if (r.stale) return;
  if (r.status === 'success') {
    if (STATE.account && Number.isFinite(Number(r.walletBalance))) STATE.account.walletBalance = r.walletBalance;
    ckSuccessToast(cur() + ' ' + Number(r.amount).toLocaleString('en-US') + ' added to your wallet');
    return loadBonuses();
  }
  btn.disabled = false; btn.textContent = label;
  notify(r.message || 'Could not claim that bonus right now');
  if (r.code === 'ALREADY_CLAIMED' || r.code === 'BONUS_GONE') loadBonuses();
};
function openServiceLink(){
  const s = STATE.settings || {};
  const link = s.supportTelegram || '';
  if (link) { try { window.open(link, '_blank', 'noopener'); } catch (_) { location.href = link; } }
  else notify('The service link has not been set yet.');
}
window.openServiceLink = openServiceLink;
// Leaving the app and coming back lands on Daily income again, never on Daily wage.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (STATE.homeTab === 'wage') { STATE.homeTab = 'income'; if (STATE.page === 'home' && $('pageHost') && $('pageHost').querySelector('.v-home')) paintHome(); }
  if (STATE.incomeTab === 'wage') { STATE.incomeTab = 'income'; if (STATE.page === 'assets' && $('pageHost') && $('pageHost').querySelector('.ck-income')) paintAssets(); }
});
// Locking products are the ones saved as such; the rest are Hourly income. A product with no price cannot be bought, so it is never listed.
function homeTabProducts(){
  const tab = STATE.homeTab === 'wage' ? 'wage' : 'income';
  return (STATE.products || []).filter(p => p.active !== false && Number(p.price) > 0 && (ckIsWage(p) ? 'wage' : 'income') === tab);
}
function ckIsWage(p){ return !!p && p.category === 'wage'; }
function setHomeTab(t){ STATE.homeTab = t === 'wage' ? 'wage' : 'income'; if (STATE.page === 'home') paintHome(); }
window.setHomeTab = setHomeTab;
function paintHome(){
  const tab = STATE.homeTab === 'wage' ? 'wage' : 'income';
  // A product the admin switched off (Active unticked) is not offered on Home; owners still see it on Income.
  const products = homeTabProducts();
  const html = `
<div class="v-page v-home">
  ${vBannerHtml()}
  <div class="v-quick ck-quick">
    <button onclick="openDepositSheet()"><span class="ck-ic" style="--c:#31c879">${CK_ICONS.deposit}</span><b>Deposit</b></button>
    <button onclick="openWithdrawSheet()"><span class="ck-ic" style="--c:#f9ab2d">${CK_ICONS.withdraw}</span><b>Withdraw</b></button>
    <button onclick="openBonusSheet()"><span class="ck-ic" style="--c:#e0486f">${CK_ICONS.bonus}</span><b>Bonus</b></button>
    <button onclick="openServiceLink()"><span class="ck-ic" style="--c:#4b8afe">${CK_ICONS.service}</span><b>Service</b></button>
    <button onclick="openGroupLink()"><span class="ck-ic" style="--c:#7f59fa">${CK_ICONS.group}</span><b>Group</b></button>
  </div>
  <div class="ck-tabs" role="tablist">
    <button type="button" role="tab" class="${tab === 'income' ? 'on' : ''}" onclick="setHomeTab('income')">Hourly Income</button>
    <button type="button" role="tab" class="${tab === 'wage' ? 'on' : ''}" onclick="setHomeTab('wage')">Locking</button>
  </div>
  <div id="homeProducts">${products.length ? products.map(vProductCardHtml).join('') : (STATE.products ? '<div class="v-empty">NO DATA</div>' : '')}</div>
</div>`;
  $('pageHost').innerHTML = html;
  startHomeCarousel();
  startProductCountdowns();
  // the spinning wheel icon: shown on Home only while the owner has the wheel on
  if (!STATE.wheel || Date.now() - _wheelAt > 20000) loadWheelStatus().catch(() => {}); else wheelFabSync();
  loadDuelConfig(false).catch(() => {});
}
function patchHomeBalances(){
  const account = STATE.account || {};
  for (const [id, key] of [['homeWalletBalance','walletBalance'], ['homeTotalEarned','totalEarned'], ['homeTotalDeposited','totalDeposited'], ['homeTotalWithdrawn','totalWithdrawn']]) {
    const el = $(id);
    if (el) el.textContent = fmtUGX(account[key]);
  }
  // The figures the current screens actually show: My (balance), Income (total earnings) and the Balance Record header.
  for (const [id, key] of [['myBalance','walletBalance'], ['myDeposited','totalDeposited'], ['myEarned','totalEarned']]) {
    const el = $(id);
    if (el) el.textContent = numGroup(account[key], false);
  }
  for (const [id, key] of [['incomeTotal','totalEarned'], ['recBalance','walletBalance']]) {
    const el = $(id);
    if (el) el.textContent = vMoney2(account[key]);
  }
  { const el = $('witBalance'); if (el) el.textContent = numGroup(account.walletBalance, true); }
}
// THE single place this app works out what a product pays. /public/products
// already sends resolved expectedReturn/cycle/dailyPayout figures computed
// by the same code that credits the money, so the normal path here is just
// to read them. The fallback exists only for a client running against an
// older build of the server, and it mirrors server.js's
// productExpectedReturn() exactly: the per-product multiplier wins over a
// stored expectedReturn, which wins over the global x30.
// Do not re-derive a payout anywhere else. Three screens each had their own
// slightly different formula before this, and once a multiplier was set on a
// product that still carried an inherited expectedReturn, the card and the
// buy-confirm dialog quoted a total the server was never going to pay.
function planFigures(p){
  const price = Number(p.price) || 0;
  const cycle = Number(p.cycle) || 150;
  const stored = Number(p.expectedReturn);
  const daily = Number(p.dailyPayout);
  // dailyPayout is only ever present on the resolved server view, so its
  // presence is what tells us expectedReturn has already been worked out.
  if (Number.isFinite(daily) && daily > 0 && Number.isFinite(stored) && stored > 0)
    return { price, cycle, expected: Math.round(stored), daily };
  const mult = Number(p.multiplier);
  const expected = (Number.isFinite(mult) && mult > 0) ? Math.round(price * mult)
    : (Number.isFinite(stored) && stored > 0) ? Math.round(stored)
    : Math.round(price * 30);
  return { price, cycle, expected, daily: Math.round(Math.max(0, expected - price) / cycle) };
}
// HH:MM:SS, and days folded into the hours rather than shown separately -- a
// product opening in two days reads "48:00:00", which is still a countdown. A
// finished one reads 00:00:00 rather than going negative.
function fmtCountdown(ms, toMidnight){
  // Counting to midnight: whole seconds rounded UP (the last second before midnight reads 00:00:01, never a stuck 00:00:00) and never
  // above 23:59:59 (the instant after midnight is a new day, not "24:00:00").
  let s = toMidnight ? Math.min(86399, Math.max(0, Math.ceil(Number(ms) / 1000))) : Math.max(0, Math.floor(Number(ms) / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = n => String(n).padStart(2, '0');
  return pad(h) + ':' + pad(m) + ':' + pad(s);
}
// The settlement countdown of a product bought under the hourly / Locking rule: the real time left, never capped. Over a day it reads
// "6d 23:59:59" (a Locking product can be days away from its release); under a day it is HH:MM:SS. Whole seconds rounded UP, so the last
// second reads 00:00:01 and never a stuck 00:00:00. Older products keep the midnight style above.
function fmtPayLeft(ms, long){
  if (!long) return fmtCountdown(ms, true);
  let s = Math.max(0, Math.ceil(Number(ms) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = n => String(n).padStart(2, '0');
  return (d > 0 ? d + 'd ' : '') + pad(h) + ':' + pad(m) + ':' + pad(s);
}
// One timer for every scheduled card on screen. Cleared and restarted by
// whichever screen paints them, the same shape startPlanCountdowns() uses.
// When a card's moment arrives it re-fetches the catalog once, so the button
// becomes Buy Now on its own -- without that the member would sit watching
// 00:00:00 until they navigated away and back.
var _openCountdownTimer = null;
function startProductCountdowns(){
  if (_openCountdownTimer) { clearInterval(_openCountdownTimer); _openCountdownTimer = null; }
  const tick = () => {
    const nodes = document.querySelectorAll('[data-opens-at]');
    if (!nodes.length) { clearInterval(_openCountdownTimer); _openCountdownTimer = null; return; }
    let due = false;
    nodes.forEach(el => {
      const left = Number(el.getAttribute('data-opens-at')) - ckNow();
      if (left <= 0) { due = true; el.textContent = 'Opening…'; return; }
      el.textContent = 'Coming soon in ' + fmtCountdown(left);
    });
    if (due) {
      clearInterval(_openCountdownTimer); _openCountdownTimer = null;
      // A phone clock that runs ahead of the server would make this fire again at once after every refresh (the server still says
      // "not open yet"): ask again at most every 30 s.
      const wait = 30000 - (Date.now() - _catalogRefreshedAt);
      if (wait > 0) { if (!_catalogRetryTimer) _catalogRetryTimer = setTimeout(() => { _catalogRetryTimer = null; refreshCatalogNow(); }, wait); }
      else refreshCatalogNow();
    }
  };
  tick();
  _openCountdownTimer = setInterval(tick, 1000);
}
var _catalogRefreshedAt = 0, _catalogRetryTimer = null;
async function refreshCatalogNow(){
  _catalogRefreshedAt = Date.now();
  const r = await api('/public/products');
  if (r.status === 'success') {
    STATE.products = r.products;
    if (STATE.page === 'home') paintHome();
  }
}

async function renderAssets(){
  const hadCache = Array.isArray(STATE.investments);
  ckShell('Income');
  const [pr, ir, ar] = await Promise.all([api('/public/products'), api('/investments'), api('/account')]);
  if (pr.status === 'success' && Array.isArray(pr.products)) STATE.products = pr.products;
  if (ir.status === 'success' && Array.isArray(ir.investments)) STATE.investments = ir.investments;
  else if (!hadCache) STATE.investments = [];
  if (ar.status === 'success') STATE.account = ar.account;
  if (STATE.page !== 'assets') return; // navigated away while awaiting
  paintAssets();
}
// One card per asset the member owns. Expiry is the purchase moment plus the
// asset's own cycle length (the same planStats() figure every progress bar uses).
// Cashback is paid every 24 hours from the purchase (a member's first purchase pays its first one at once), so the settlement countdown runs to
// this product's next payment: its first payment instant (payoutFirstAt) plus one day for every payment already made. A product bought before
// that rule has no payoutFirstAt and keeps counting to the next midnight of the member's own clock.
function nextMidnightMs(now){
  const off = tzOffMs(), t = now == null ? ckNow() : now;
  return Math.floor((t + off) / 86400000) * 86400000 + 86400000 - off;
}
function nextPayoutMs(inv, now){
  const first = inv && inv.payoutFirstAt ? new Date(inv.payoutFirstAt).getTime() : 0;
  if (!(first > 0)) return nextMidnightMs(now);
  const per = Number(inv.periodMs) > 0 ? Number(inv.periodMs) : 86400000;
  return first + Math.max(0, Number(inv.payoutsMade) || 0) * per;
}
function vOwnedCardHtml(inv){
  const st = planStats(inv);
  const p = (STATE.products || []).find(x => x.key === inv.tierKey) || {};
  const name = inv.tierLabel || p.name || 'Product';
  const img = p.image ? `<img src="${esc(p.image)}" alt="" onerror="this.remove()">` : '';
  return `
  <article class="ck-oc">
    <div class="ck-oc-b">
      <dl class="ck-oc-rows">
        ${ckRow('Price', ckMoney(st.amount))}
        ${ckRow('Daily profit', ckMoney(st.daily))}
        ${ckRow('Days', String(st.total))}
        ${ckRow(st.newRule ? 'Total return' : 'Total profit', ckMoney(st.expected))}
      </dl>
      <div class="ck-oc-img${p.image ? ' has-img' : ''}">${img}${invCategory(inv) === 'wage' && !st.matured ? '<i class="ck-oc-wmul"></i>' : ''}<em class="ck-oc-st${st.matured ? ' done' : ''}${invCategory(inv) === 'wage' ? ' ck-oc-wst' : ''}">${st.matured ? 'Completed' : 'Running'}${invCategory(inv) === 'wage' ? (st.newRule ? (st.matured ? '<br>Released' : '<br>Locked') : '<br>Free') : ''}</em><span class="ck-oc-name">${esc(name)}</span></div>
    </div>
    ${st.matured ? '' : `<div class="ck-oc-cd"><span>Settlement countdown</span><b data-pay-at="${nextPayoutMs(inv)}"${st.newRule ? ' data-long="1"' : ''}>${fmtPayLeft(nextPayoutMs(inv) - ckNow(), st.newRule)}</b></div>`}
  </article>`;
}
// The settlement countdown on each running card ticks every second; when one reaches zero the list is read again (the payout has just landed).
var _incTimer = null;
function startIncomeCountdowns(){
  if (_incTimer) { clearTimeout(_incTimer); _incTimer = null; }
  const tick = () => {
    _incTimer = null;
    const nodes = document.querySelectorAll('[data-pay-at]');
    if (!nodes.length || STATE.page !== 'assets') return;
    const now = ckNow();
    let due = false, soonest = Infinity;
    nodes.forEach(el => {
      const left = Number(el.getAttribute('data-pay-at')) - now;
      el.textContent = fmtPayLeft(left, el.getAttribute('data-long') === '1');
      // At zero the list is read again after a moment (the payment lands within a second of the due time); if it has not landed yet it is
      // read again every 3 seconds, up to 8 times, so a card never stays stuck at 00:00:00.
      if (left <= 0) { const tries = Number(el.dataset.tries) || 0, last = Number(el.dataset.last) || 0; if (tries < 8 && now - last >= (tries ? 3000 : 0)) { el.dataset.tries = String(tries + 1); el.dataset.last = String(now); due = true; } }
      else if (left < soonest) soonest = left;
    });
    // A payment just fell due: it has landed (or lands in a moment), so the list is read again to show it.
    if (due) {
      setTimeout(async () => {
        const r = await api('/investments');
        if (r.status === 'success' && Array.isArray(r.investments)) { STATE.investments = r.investments; if (STATE.page === 'assets') paintAssets(); }
      }, 2500);
    }
    // The next tick lands just after the next whole second of the server's clock, so the figure changes exactly when the second does.
    _incTimer = setTimeout(tick, ((isFinite(soonest) ? soonest % 1000 : 0) || 1000) + 15);
  };
  tick();
}
// Coming back to the app: the timers were frozen while it was away, so the figure is corrected at once.
document.addEventListener('visibilitychange', () => { if (!document.hidden && _incTimer && STATE.page === 'assets') { clearTimeout(_incTimer); startIncomeCountdowns(); } });
window.setIncomeTab = function(t){ STATE.incomeTab = t === 'wage' ? 'wage' : 'income'; if (STATE.page === 'assets') paintAssets(); };
function statementStampMs(ms){
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '—';
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
// The Income tab a plan lives in is decided by the plan itself (stamped when it was bought or activated; an older plan is read from what it
// cost: a task product costs nothing), never by the product's current settings, so it cannot move if the admin edits or removes the product.
function invCategory(i){ return i && (i.category === 'wage' || i.category === 'income') ? i.category : ((Number(i && i.amount) || 0) === 0 ? 'wage' : 'income'); }
function paintAssets(){
  const tab = STATE.incomeTab === 'wage' ? 'wage' : 'income';
  // Running products first, newest first inside each group; the id is the last tie-break so the order never shuffles between refreshes.
  const owned = (STATE.investments || []).filter(i => (i.status === 'active' || i.status === 'matured')
    && invCategory(i) === tab).sort((x, y) =>
    (x.status === 'active' ? 0 : 1) - (y.status === 'active' ? 0 : 1)
    || (new Date(y.createdAt || 0).getTime() || 0) - (new Date(x.createdAt || 0).getTime() || 0)
    || String(x.id || '').localeCompare(String(y.id || '')));
  const html = `
<div class="ck-sub ck-income v-income">
  ${ckHeader('Income')}
  <div class="ck-tabs ck-inc-tabs" role="tablist">
    <button type="button" role="tab" class="${tab === 'income' ? 'on' : ''}" onclick="setIncomeTab('income')">Hourly Income</button>
    <button type="button" role="tab" class="${tab === 'wage' ? 'on' : ''}" onclick="setIncomeTab('wage')">Locking</button>
  </div>
  <div class="ck-inc-list" id="ownedAssets">${owned.length ? owned.map(vOwnedCardHtml).join('') : '<div class="v-empty ck-nodata">NO DATA</div>'}</div>
</div>`;
  $('pageHost').innerHTML = html;
  startIncomeCountdowns();
}
// ── REFERRAL (own tab) ──
// Owner: "introduce a new nav icon just between my products and team, it is
// called referral, so here there will be that banner and referral link and
// instruction, so remove them from team and they come here to this tab."
// The address the member's INVITE LINK should carry -- a random one of his
// own country's short addresses, picked by the server. Asked for on every
// open of this screen, which is the point: owner "not login session changes
// rotation of a link but also clicking back there to that section of copying
// referral code, a server looks for another subdomain of that very country
// randomly." Going back to Referral picks again, so over time every one of
// the country's addresses gets used.
//
// The last pick is kept in STATE so a repeat open paints the rotated link
// immediately instead of flashing the address the member is browsing on.
// And a failure is silent by design: the link falls back to this origin,
// which is always a working invite.
function refreshShareHost(){ STATE.shareHost = ''; return Promise.resolve(); }
// ── THE INVITE LINK'S ADDRESS ──
// With a wildcard domain set up on the server (deploy/set-wildcard.sh), every invite link is made on a NEW random 4-character address of it, such as
// https://mt3c.yourdomain.com/h5/#/pages/login/reset?inviteCode=...: every time the Share screen opens and every time Copy is tapped, so a link is never
// the same twice and no one address carries all the sharing. Every such address serves the very same app. Without that setting, or when the app is open
// on some other address (the IP preview), the link keeps the address the app is open on, which always works.
var SHARE_LABEL_RESERVED = ['mail', 'smtp', 'imap', 'pop3', 'ftp1', 'cpan', 'whm1', 'host', 'test', 'demo'];
function shareLabel(){
  const letters = 'abcdefghijklmnopqrstuvwxyz', all = letters + '0123456789';
  let out = letters[shareRand(letters.length)];   // exactly 4 characters, like mt3c, mcqk or once
  for (let i = 1; i < 4; i++) out += all[shareRand(all.length)];
  return SHARE_LABEL_RESERVED.indexOf(out) >= 0 ? shareLabel() : out;
}
function shareRand(n){
  try { const a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; } catch (_) { return Math.floor(Math.random() * n); }
}
function shareOrigin(){
  const d = String((STATE.settings || {}).shareDomain || '').toLowerCase();
  const h = location.hostname.toLowerCase();
  if (!d || location.protocol !== 'https:' || !(h === d || h.endsWith('.' + d))) return location.origin;
  return 'https://' + shareLabel() + '.' + d;
}
// The invite link is the address plus ?ref=CODE (for example https://ug.example.com/?ref=58E6BX). Links made in the older forms keep working (captureReferralFromUrl).
function shareLinkFor(code){ return code ? `${shareOrigin()}/?ref=${encodeURIComponent(String(code).toUpperCase())}` : ''; }
window.copyShareLink = function(btn){
  const t = STATE.teamStats || {}, a = STATE.account || {};
  const link = shareLinkFor(a.referralCode || t.referralCode || '');
  if (!link) return;
  const el = document.querySelector('.ck-url'); if (el) el.textContent = link;
  writeClipboard(link, btn || null);
};
// ── MY ASSETS investment helpers ──
var _investmentsLoadFailed = false;
var MONTHS_SHORT = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
function fmtDay(value){
  if (!value) return '—';
  const d = new Date(typeof value === 'number' ? value : String(value));
  if (isNaN(d.getTime())) return '—';
  // Owner: "even bought should carry the time bought at."
  // 24-hour, matching the ledger's own "23:21" and the plan countdown's
  // HH:MM:SS -- one clock across the app, and no am/pm to misread. The
  // getters are LOCAL, so a member in Kampala sees the moment they tapped
  // Buy, not the UTC instant the server wrote down.
  const t = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  return d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()] + ' ' + d.getFullYear() + ' at ' + t;
}
// Deposit result marks, traced from the owner's two pictures (green tick badge, red cross badge).
var PAY_OK_ART = 'M316.5 694.5C292.9 692.3 268.0 687.5 246.5 680.9C233.9 677.0 210.0 668.0 210.0 667.1C210.0 666.7 209.1 666.4 207.9 666.3C204.1 666.0 170.5 647.8 156.5 638.4C-27.6 515.5 -53.7 256.8 102.4 101.7C239.3 -34.4 458.9 -33.7 595.3 103.3C601.7 109.8 607.0 115.4 607.0 115.8C607.0 116.2 603.0 118.9 598.1 121.7L589.2 126.8L578.3 116.1C417.3 -42.0 151.0 3.9 53.4 206.5C-40.2 400.9 78.7 632.9 291.0 669.9C317.8 674.6 360.4 676.1 383.5 673.2C488.4 659.9 575.7 603.8 628.7 515.5C647.9 483.6 665.7 436.2 669.6 406.9C670.0 404.2 670.7 402.0 671.2 402.0C671.7 402.0 671.8 401.5 671.5 401.0C671.2 400.4 671.7 394.2 672.6 387.2C674.8 371.7 675.1 327.9 673.2 312.5C667.0 263.5 652.8 220.9 628.9 180.8L622.9 170.6L630.3 163.2L637.8 155.9L640.3 159.2C648.7 170.3 665.9 204.8 673.9 226.1C683.0 250.6 691.8 286.1 692.3 300.2C692.4 303.4 692.8 306.0 693.1 306.0C693.4 306.0 694.2 312.9 694.8 321.2C711.2 535.8 530.6 714.0 316.5 694.5ZM334.0 645.3C299.1 642.8 272.5 637.4 244.5 627.0C113.2 578.2 33.9 444.8 53.5 305.7C71.8 175.7 174.8 72.5 305.0 53.6C394.8 40.5 489.0 70.3 551.9 131.6L563.5 142.9L550.0 152.2C481.4 199.6 411.8 266.8 340.6 354.0C334.1 362.0 328.4 368.9 328.0 369.3C327.6 369.8 302.7 357.8 272.6 342.8L217.9 315.5L208.7 315.5C194.1 315.5 183.9 321.6 177.3 334.2C174.8 338.9 174.5 340.6 174.5 349.0C174.5 363.3 175.4 364.8 203.0 395.0C267.6 465.8 311.7 506.8 335.4 518.1C354.3 527.1 376.0 523.7 390.3 509.7C398.6 501.6 396.2 505.5 444.8 418.5C484.5 347.4 528.4 280.5 565.5 234.5C579.5 217.1 600.1 194.0 601.6 194.0C604.3 194.0 619.1 223.3 626.9 244.4C667.7 353.9 641.1 475.0 558.1 558.1C518.1 598.1 471.5 624.4 417.7 637.5C393.3 643.4 356.0 646.9 334.0 645.3ZM350.0 501.6C330.0 495.8 285.8 455.4 218.1 381.1C198.2 359.3 194.0 353.7 194.0 349.3C194.0 346.0 198.2 338.9 201.1 337.5C208.4 333.7 208.5 333.8 273.0 366.0L332.9 396.0L343.2 383.2C432.1 272.6 514.0 196.0 596.0 146.8C615.1 135.3 618.5 133.7 620.8 134.9C625.9 137.6 624.8 139.5 607.2 157.5C534.7 231.3 488.3 297.9 404.5 448.5C384.6 484.2 383.1 486.8 378.4 492.6C371.7 500.8 360.0 504.5 350.0 501.6Z';
var PAY_OK_STATIC = '<svg viewBox="0 0 696 696" aria-hidden="true"><circle cx="348" cy="348" r="348" fill="#fff"/><path fill="#42af3c" fill-rule="evenodd" d="' + PAY_OK_ART + '"/></svg>';
var PAY_FAIL_STATIC = '<svg viewBox="0 0 313 313" aria-hidden="true"><circle cx="156.5" cy="156.5" r="156.5" fill="#ea2c2c"/><g fill="#fff"><rect x="81.5" y="141.5" width="150" height="30" rx="7" transform="rotate(45 156.5 156.5)"/><rect x="81.5" y="141.5" width="150" height="30" rx="7" transform="rotate(-45 156.5 156.5)"/></g></svg>';
// The owner's tick and cross DRAW THEMSELVES on the deposit result page (ring runs round clockwise, the disc pops in, the tick is written
// from its left end to its tip; the cross: the disc pops in, then one bar after the other). They are drawn on a <canvas> with plain
// compositing, NOT with CSS-animated SVG masks: animated masks are not repainted reliably by every phone's browser (iPhones, older Android
// browsers) and the mark simply did not appear there. A canvas works the same on every phone. Checked frame by frame against the SVG-mask
// version it replaced: 32 moments each, at most 0.011 % of the pixels differ (edge smoothing). The artwork is the owner's, untouched.
// When the animation ends (or can never run: no canvas, a hidden tab, an error) the mark is replaced by the plain finished SVG above,
// which has no masks and no animation, so the final picture is always correct. It plays even when the phone asks for reduced motion:
// it is a 1.5 second status mark, and the owner wants it everywhere.
var DR_GREEN = '#42af3c', DR_RED = '#ea2c2c';
var DR_TICK = [[212, 352], [362, 486], [625, 148]];
var DR_TICK_LEN = Math.sqrt(150 * 150 + 134 * 134) + Math.sqrt(263 * 263 + 338 * 338);
function drBezier(x1, y1, x2, y2) {            // CSS cubic-bezier(x1,y1,x2,y2) as a function of time 0..1
  var cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  return function (t) {
    if (t <= 0) return 0; if (t >= 1) return 1;
    var s = t, i, x, d;
    for (i = 0; i < 8; i++) { x = ((ax * s + bx) * s + cx) * s - t; d = (3 * ax * s + 2 * bx) * s + cx; if (Math.abs(x) < 1e-6 || Math.abs(d) < 1e-6) break; s -= x / d; }
    if (s < 0 || s > 1) { var lo = 0, hi = 1; s = t; for (i = 0; i < 24; i++) { x = ((ax * s + bx) * s + cx) * s; if (x < t) lo = s; else hi = s; s = (lo + hi) / 2; } }
    return ((ay * s + by) * s + cy) * s;
  };
}
var DR_E_RING = drBezier(.5, 0, .25, 1), DR_E_TICK = drBezier(.4, 0, .2, 1), DR_E_POP = drBezier(.2, .9, .3, 1.15), DR_E_OUT = drBezier(0, 0, .58, 1);
function drClamp(x) { return x < 0 ? 0 : x > 1 ? 1 : x; }
function drTickPath(c) { c.beginPath(); c.moveTo(212, 352); c.lineTo(362, 486); c.lineTo(625, 148); }
function drCanvasKit(size) {
  function mk() { var c = document.createElement('canvas'); c.width = c.height = size; return c; }
  return { size: size, S: size / 696, L: mk(), M: mk(), G: mk() };
}
function drClear(c, size, S) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; c.setLineDash([]); c.clearRect(0, 0, size, size); c.setTransform(S, 0, 0, S, 0, 0); }
// the artwork, seen only through a mask drawn by `maskFn` (white = shown, destination-out = hidden)
function drMasked(kit, art, maskFn) {
  var L = kit.L.getContext('2d'), M = kit.M.getContext('2d');
  drClear(L, kit.size, kit.S); L.fillStyle = DR_GREEN; L.fill(art, 'evenodd');
  drClear(M, kit.size, kit.S); maskFn(M);
  L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'destination-in'; L.drawImage(kit.M, 0, 0); L.globalCompositeOperation = 'source-over';
  return kit.L;
}
function drOkFrame(kit, art, main, t) {
  var S = kit.S, size = kit.size, G = kit.G.getContext('2d'), L = kit.L.getContext('2d'), M = kit.M.getContext('2d');
  drClear(main, size, S); main.fillStyle = '#fff'; main.beginPath(); main.arc(348, 348, 348, 0, 6.2831853); main.fill();
  var p1 = DR_E_RING(drClamp(t / 600)), p2 = DR_E_TICK(drClamp((t - 1000) / 500)), q = DR_E_POP(drClamp((t - 550) / 400));
  // 1. the ring, clockwise from the top, with the tick's place left out
  if (p1 > 0) {
    var C = 6.2831853 * 345;
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(drMasked(kit, art, function (m) {
      m.lineWidth = 110; m.strokeStyle = '#fff'; m.setLineDash([p1 * C, C * 3]); m.beginPath(); m.arc(348, 348, 345, -1.5707963, 4.712389, false); m.stroke(); m.setLineDash([]);
      m.globalCompositeOperation = 'destination-out'; m.lineWidth = 200; m.lineCap = 'round'; m.lineJoin = 'round'; drTickPath(m); m.stroke();
    }), 0, 0);
  }
  // 2. the disc pops in, its tick still hidden under a green cover that is wiped away along the tick
  if (t >= 550) {
    drClear(G, size, S);
    G.setTransform(1, 0, 0, 1, 0, 0);
    G.drawImage(drMasked(kit, art, function (m) { m.fillStyle = '#fff'; m.beginPath(); m.arc(348, 348, 300, 0, 6.2831853); m.fill(); }), 0, 0);
    drClear(L, size, S); L.save(); L.beginPath(); L.arc(348, 348, 296, 0, 6.2831853); L.clip();
    L.strokeStyle = DR_GREEN; L.lineWidth = 200; L.lineCap = 'round'; L.lineJoin = 'round'; drTickPath(L); L.stroke(); L.restore();
    drClear(M, size, S); M.fillStyle = '#fff'; M.fillRect(0, 0, 696, 696);
    if (p2 > 0) { M.globalCompositeOperation = 'destination-out'; M.lineWidth = 210; M.lineCap = 'round'; M.lineJoin = 'round'; M.setLineDash([p2 * DR_TICK_LEN, DR_TICK_LEN * 3]); drTickPath(M); M.stroke(); M.setLineDash([]); }
    L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'destination-in'; L.drawImage(kit.M, 0, 0); L.globalCompositeOperation = 'source-over';
    G.setTransform(1, 0, 0, 1, 0, 0); G.drawImage(kit.L, 0, 0);
    main.setTransform(S, 0, 0, S, 0, 0); main.save(); main.globalAlpha = drClamp(q); main.translate(348, 348); main.scale(.6 + .4 * q, .6 + .4 * q); main.translate(-348, -348);
    main.drawImage(kit.G, 0, 0, 696, 696); main.restore();
  }
  // 3. the tip of the tick that leaves the disc
  if (p2 > 0) {
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.drawImage(drMasked(kit, art, function (m) {
      m.strokeStyle = '#fff'; m.lineWidth = 210; m.lineCap = 'round'; m.lineJoin = 'round'; m.setLineDash([p2 * DR_TICK_LEN, DR_TICK_LEN * 3]); drTickPath(m); m.stroke(); m.setLineDash([]);
      m.globalCompositeOperation = 'destination-out'; m.beginPath(); m.arc(348, 348, 297, 0, 6.2831853); m.fill();
    }), 0, 0);
  }
}
function drBar(c, deg) {                         // the owner's white bar: 150 x 30, corner radius 7, turned about the disc's centre
  c.save(); c.translate(156.5, 156.5); c.rotate(deg * Math.PI / 180); c.translate(-156.5, -156.5);
  var x = 81.5, y = 141.5, w = 150, h = 30, r = 7; c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r); c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
  c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r); c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.restore();
}
function drFailFrame(kit, main, t) {
  var size = kit.size, S = kit.S, L = kit.L.getContext('2d'), M = kit.M.getContext('2d');
  drClear(main, size, S);
  var q = DR_E_POP(drClamp(t / 400));
  main.save(); main.globalAlpha = drClamp(q); main.translate(156.5, 156.5); main.scale(.6 + .4 * q, .6 + .4 * q); main.translate(-156.5, -156.5);
  main.fillStyle = DR_RED; main.beginPath(); main.arc(156.5, 156.5, 156.5, 0, 6.2831853); main.fill(); main.restore();
  var bars = [[45, 95, 95, 218, 218, drClamp((t - 450) / 260)], [-45, 95, 218, 218, 95, drClamp((t - 720) / 260)]];
  for (var i = 0; i < 2; i++) {
    var b = bars[i], p = DR_E_OUT(b[5]); if (p <= 0) continue;
    drClear(L, size, S); drBar(L, b[0]);
    drClear(M, size, S); M.strokeStyle = '#fff'; M.lineWidth = 46; var Ln = Math.sqrt((b[3] - b[1]) * (b[3] - b[1]) + (b[4] - b[2]) * (b[4] - b[2])); M.setLineDash([p * Ln, Ln * 3]); M.beginPath(); M.moveTo(b[1], b[2]); M.lineTo(b[3], b[4]); M.stroke(); M.setLineDash([]);
    L.setTransform(1, 0, 0, 1, 0, 0); L.globalCompositeOperation = 'destination-in'; L.drawImage(kit.M, 0, 0); L.globalCompositeOperation = 'source-over';
    main.setTransform(1, 0, 0, 1, 0, 0); main.drawImage(kit.L, 0, 0);
  }
}
var _drToken = 0;
// A failed payment: once the cross has been drawn it shakes and the phone buzzes (once per drawing).
function failShake(box, tok){
  if (tok !== _drToken || !box.classList) return;
  box.classList.remove('dep-shake'); void box.offsetWidth; box.classList.add('dep-shake');
  try { if (navigator.vibrate) navigator.vibrate([90, 50, 90, 50, 160]); } catch (e) {}
}
function playStatusIcon(box, kind){
  var tok = ++_drToken, ok = kind === 'ok', still = ok ? PAY_OK_STATIC : PAY_FAIL_STATIC, END = ok ? 1560 : 1000, shook = false;
  box.classList.remove('dep-shake');
  function drawn(){ if (!ok && !shook) { shook = true; failShake(box, tok); } }
  function finish(){ if (tok === _drToken && box.firstChild && box.firstChild.tagName === 'CANVAS') box.innerHTML = still; drawn(); }
  try {
    if (typeof Path2D !== 'function') { box.innerHTML = still; drawn(); return; }
    var dpr = Math.min(window.devicePixelRatio || 1, 3), size = Math.round(120 * dpr);   // the mark is 120 CSS pixels (see .dep-status-icon>canvas)
    var cv = document.createElement('canvas'); cv.width = cv.height = size; cv.className = 'dr-canvas'; cv.setAttribute('aria-hidden', 'true');
    var main = cv.getContext('2d'), kit = drCanvasKit(size), art = ok ? new Path2D(PAY_OK_ART) : null;
    if (!ok) kit.S = size / 313;
    if (ok) drOkFrame(kit, art, main, 0); else drFailFrame(kit, main, 0);
    box.innerHTML = ''; box.appendChild(cv);
    var t0 = null;
    var step = function(now){
      if (tok !== _drToken || cv.parentNode !== box) return;
      if (t0 === null) t0 = now;
      var t = now - t0;
      if (t >= END) { finish(); return; }
      try { if (ok) drOkFrame(kit, art, main, t); else drFailFrame(kit, main, t); } catch (e) { finish(); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    setTimeout(finish, END + 1500);
  } catch (e) { box.innerHTML = still; drawn(); }
}
// Waiting for the payment: a dot travels from the phone to the wallet (nothing rotates).
var DEPOSIT_POLL_FLOW = '<div class="dep-flow" role="img" aria-label="Processing payment">'
  + '<span class="dep-flow-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="2.5" width="11" height="19" rx="2.6"/><path d="M10.5 18.5h3"/></svg></span>'
  + '<span class="dep-flow-track"><i></i><i></i><i></i><i></i></span>'
  + '<span class="dep-flow-ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V6.8A2.3 2.3 0 0 1 6.3 4.5H17v3.5"/><rect x="3" y="7.5" width="18" height="12.5" rx="2.6"/><path d="M16 13.8h5"/></svg></span>'
  + '</div>';
// Every figure this screen shows about one plan, worked out in one place so
// the summary band and the row can never disagree.
function planStats(inv){
  // The CYCLE LENGTH -- the "of 30" in "Day 4 of 30", and what daysLeft counts
  // down from. /invest/create always stamps payoutsTotal onto the investment,
  // so that is the answer for anything bought through the app -- but a document
  // written before that field existed has none, and a bare `|| 150` would then
  // measure a plan against 150 days regardless of the cycle it was actually
  // sold on: a 30-day plan four days in would say "Day 4 of 150" and claim 146
  // days left. Fall back through the product's own cycle and the platform
  // default before resorting to a constant.
  const prod = (STATE.products || []).find(p => p.key === inv.tierKey);
  const newRule = inv.payoutModel === 'principal-last';
  const per = Number(inv.periodMs) > 0 ? Number(inv.periodMs) : 86400000;
  // A product bought under the hourly / Locking rule pays many (hourly) or one (Locking) payments, so its length in DAYS is its own cycle,
  // and the days gone are worked out from the payments made.
  const payments = Number(inv.payoutsTotal)
    || (prod && Number(prod.cycle))
    || Number((STATE.settings || {}).cycleDays)
    || 150;
  const total = newRule ? (Number(inv.cycle) || Math.max(1, Math.round(payments * per / 86400000))) : payments;
  const made = newRule
    ? Math.min(Math.floor((Number(inv.payoutsMade) || 0) * per / 86400000), total)
    : Math.min(Number(inv.payoutsMade) || 0, total);
  const expected = Number(inv.expectedReturn) || 0;
  const earned = Number(inv.paidOut) || 0;
  const matured = inv.status === 'matured' || (Number(inv.payoutsMade) || 0) >= payments;
  const principal = newRule ? Math.max(0, Math.min(Number(inv.principal) || 0, expected)) : 0;
  return {
    total, made, expected, earned, matured, newRule, locked: newRule && per > 3600000, profit: Math.max(0, expected - principal),
    // the profit earned so far, without the purchase price coming back at the end
    earnedProfit: newRule ? Math.min(earned, Math.max(0, expected - principal)) : earned,
    amount: Number(inv.amount) || 0,
    daily: Number(inv.dailyPayout) || 0,
    // What is still to come. Clamped at zero so a plan that over-paid by a
    // rounding shilling never shows a negative "left to earn".
    remaining: Math.max(0, expected - earned),
    daysLeft: Math.max(0, total - made),
    createdMs: new Date(inv.createdAt || Date.now()).getTime(),
  };
}
function myAssetRowHtml(inv){
  const st = planStats(inv);
  const p = (STATE.products || []).find(x => x.key === inv.tierKey) || {};
  const name = inv.tierLabel || p.name || 'Product';
  const initial = esc(String(name || '?').trim()[0] || '?');
  const thumb = p.image
    ? `<img src="${esc(p.image)}" alt="" onerror="this.outerHTML='&lt;span&gt;${initial}&lt;/span&gt;'">`
    : `<span>${initial}</span>`;
  const progress = st.total > 0 ? Math.max(0, Math.min(100, (st.made / st.total) * 100)) : 0;
  return `
  <div class="my-asset-row ${st.matured ? 'done' : ''}">
    <div class="mar-head">
      <div class="mar-thumb">${thumb}</div>
      <div class="mar-id">
        <div class="mar-name">${esc(name)}</div>
        <div class="mar-date">${esc(fmtDay(inv.createdAt))}</div>
      </div>
      <span class="mar-status">${st.matured ? 'Completed' : 'Ongoing'}</span>
    </div>
    <div class="mar-values">
      <div><span>Invested</span><b class="mono">${fmtUGXCents(st.amount)}</b></div>
      <div><span>Earned</span><b class="mono">${fmtUGXCents(st.earnedProfit)}</b></div>
      <div><span>${st.matured ? 'Return' : 'Daily'}</span><b class="mono">${fmtUGXCents(st.matured ? st.expected : st.daily)}</b></div>
    </div>
    <div class="mar-progress"><i style="width:${progress}%"></i></div>
    <div class="mar-foot">
      <span>${st.matured ? 'Finished' : `Day ${st.made} of ${st.total}`}</span>
      <span>${st.matured ? fmtUGXCents(st.expected) + ' paid' : fmtUGXCents(st.remaining) + ' remaining'}</span>
    </div>
  </div>`;
}
function myAssetsInnerHtml(){
  const investments = (STATE.investments || []).filter(i => i.status === 'active' || i.status === 'matured');
  if (!Array.isArray(STATE.investments) && _investmentsLoadFailed) {
    return '<div class="my-assets-empty">Could not load your products.</div>';
  }
  if (!investments.length) return '<div class="my-assets-empty">No investments yet. Browse Products to get started.</div>';
  return '<div class="my-assets-list">' + investments.map(myAssetRowHtml).join('') + '</div>';
}
function paintMyAssetsInner(){
  const box = document.getElementById('myAssetsInner');
  if (!box) return;
  box.innerHTML = myAssetsInnerHtml();
}
// Live-ticking "Next cashback in HH:MM:SS" on each active plan card. Cleared
// whenever the page changes away from My Products so it never keeps ticking
// (and leaking a timer) in the background.
// ── TEAM ──
// subagent-audit-caught: same stale-deferred-repaint class Round 59 fixed
// for Withdraw/Withdrawal Accounts, here on Team -- tapping
// a not-yet-cached level then quickly tapping back to an already-cached
// one used to let the first tap's slow fetch land later and silently
// replace the visible (different) level's member list.
var _activeTeamLevel = null;
var _teamMembersAt = {};            // when each level's list was last fetched
var _teamMembersFailed = {};        // a level whose last fetch failed (shows a retry line, never "no members")
var TEAM_LIST_FRESH_MS = 15000;
// Shows the level's list at once when one is already held, then (if it is older than a few seconds
// or was never fetched) fetches a fresh one and repaints it. A failed fetch keeps whatever list was
// on screen and is never stored as an empty list: that used to read "No members at this level yet"
// for the rest of the session after one dropped connection.
window.switchTeamLevel = async function(level){
  _activeTeamLevel = level;
  ckExpectLoad();
  { const lt = document.querySelector('.ck-lvtabs'); if (lt) lt.style.setProperty('--i', String(level - 1)); }
  const hd = document.querySelector('.ck-team .ck-hd h1'); if (hd) hd.textContent = 'Team LV.' + level;

  document.querySelectorAll('.v-level').forEach(el => el.classList.toggle('on', Number(el.dataset.level) === level));
  const held = !!STATE.teamMembers[level];
  const fresh = held && Date.now() - (_teamMembersAt[level] || 0) < TEAM_LIST_FRESH_MS;
  // A list read a moment ago shows at once; an older one waits for the new read and appears once, not twice.
  if (fresh) { renderTeamMembers(level); return; }
  { const box = $('teamMembersBox'); if (box) box.innerHTML = teamLoadingHtml(); }
  const r = await api('/team/members?level=' + level);
  if (r.status === 'success') { STATE.teamMembers[level] = r.members; _teamMembersAt[level] = Date.now(); _teamMembersFailed[level] = false; }
  else _teamMembersFailed[level] = true;
  if (_activeTeamLevel === level && STATE.page === 'network') renderTeamMembers(level);
};
// The "Loading . . ." word, centred, while a list is in flight.
function teamLoadingHtml(){ return ''; }
// The small "Loading..." word shown inside a page while its data arrives (same word and
// font as the start-up loader, bouncing a little).
var NAV_LOADER = '<span class="nav-loading">Loading...</span>';
function maskPhone(phone){
  // "706****1455": the first three and last four digits of the local number
  // (country code and leading zero dropped), enough to recognise your own
  // referral and not a usable number.
  let d = String(phone||'').replace(/\D/g,'');
  const dc = dial();
  if (d.slice(0, dc.length) === dc) d = d.slice(dc.length);
  d = d.replace(/^0+/, '');
  if (d.length < 7) return phone || '';
  return d.slice(0, 3) + '****' + d.slice(-4);
}
// The exact date and time a member joined, as his mockup prints it:
// "07/09/2026 01:21" -- day/month/year and a 24-hour clock.
//
// Owner: "l told you removed joined one day ago, l need that exactly what
// you're seeing." This replaced a timeAgo() that answered "1 day ago" /
// "2 weeks ago". Relative wording reads more naturally in most places, but
// not in a downline list: it is the one screen where a member wants to know
// WHEN somebody joined, to line it up against a commission they were paid,
// and "2 weeks ago" cannot be lined up against anything.
//
// Built from the local date parts rather than toLocaleString(): the format
// has to be the one in his mockup on every phone, and a locale string is
// whatever the handset is set to -- an en-US phone would print 9/7/2026 and
// silently swap the day and the month on a screen about money.
function joinedStamp(ts){
  if (!ts) return '';
  const ms = typeof ts === 'object' && ts.seconds ? ts.seconds*1000 : new Date(ts).getTime();
  if (!ms || isNaN(ms)) return '';
  const d = new Date(ms);
  const p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth()+1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function renderTeamMembers(level){
  const members = STATE.teamMembers[level] || [];
  const box = $('teamMembersBox');
  if (!box) return;
  if (!STATE.teamMembers[level] && _teamMembersFailed[level]) { box.innerHTML = '<div class="v-empty" onclick="switchTeamLevel(' + level + ')">Could not load your team</div>'; return; }
  if (!members.length) { box.innerHTML = '<div class="v-empty">NO DATA</div>'; return; }
  const pic = STATE.avatarImg ? ` style="background-image:url('${esc(STATE.avatarImg)}')"` : '';
  box.innerHTML = members.map(m => {
    const bought = Number(m.invested) > 0;
    return `
  <div class="ck-mem">
    <span class="ck-mem-av${STATE.avatarImg ? ' has-img' : ''}"${pic}></span>
    <div class="ck-mem-body">
      <div class="ck-mem-top"><b>Mobile： ${esc(m.phoneRef || m.phoneMasked || maskPhone(m.phone))}</b>${bought ? '<em>Purchased</em>' : ''}</div>
      <div class="ck-mem-mid"><span class="${bought ? 'g' : ''}">Deposit： ${esc(ckNum(m.deposited))}</span><span class="${Number(m.withdrawn) > 0 ? 'r' : ''}">Withdraw： ${esc(ckNum(m.withdrawn))}</span></div>
      <div class="ck-mem-time">Time : ${esc(ckStamp(m.createdAt))}</div>
    </div>
  </div>`;
  }).join('');
}
async function renderNetwork(){
  // One load: the header shows while the member's own figures and list are read, then the whole page appears once.
  const hadCache = !!STATE.teamStats;
  const level = _activeTeamLevel || 1;
  ckShell('Team LV.' + level);
  const [r, m] = await Promise.all([ api('/team/stats'), api('/team/members?level=' + level) ]);
  if (r.status === 'success') STATE.teamStats = r;
  else if (!hadCache) STATE.teamStats = { referralCode:'', commRates:{l1:0,l2:0,l3:0}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamCommission:0, teamDeposits:0, levelCommission:{l1:0,l2:0,l3:0} };
  if (m.status === 'success') { STATE.teamMembers[level] = m.members; _teamMembersAt[level] = Date.now(); _teamMembersFailed[level] = false; }
  else _teamMembersFailed[level] = true;
  if (STATE.page !== 'network') return;
  paintNetwork();
}
// ── SHARE ── the invitation link, the invitation code and what each level earns (the figures come from /team/stats).
async function renderShare(){
  const hadCache = !!STATE.teamStats;
  ckShell('Share');
  const r = await api('/team/stats');
  if (r.status === 'success') STATE.teamStats = r;
  else if (!hadCache) STATE.teamStats = { referralCode:'', commRates:{l1:0,l2:0,l3:0}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamCommission:0, teamDeposits:0, levelCommission:{l1:0,l2:0,l3:0} };
  if (STATE.page !== 'share') return;
  paintShare();
}
function ckShell(title){ $('pageHost').innerHTML = '<div class="ck-sub ck-shell">' + ckHeader(title) + '</div>'; }
function ckHeader(title, back){
  return `<header class="ck-hd">${back ? `<button class="ck-back" type="button" aria-label="Back" onclick="${back}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4.5 7.5 12l7.5 7.5"/></svg></button>` : ''}<h1>${esc(title)}</h1></header>`;
}
function ckHero(img, cls){ return `<div class="ck-hero ${cls || ''}${img ? ' has-img' : ''}"${img ? ` style="background-image:url('${esc(img)}')"` : ''}></div>`; }
function paintShare(){
  const t = STATE.teamStats || { referralCode:'', commRates:{} };
  const rates = t.commRates || {};
  const a = STATE.account || {};
  const code = a.referralCode || t.referralCode || '';
  const link = shareLinkFor(code);
  $('pageHost').innerHTML = `
<div class="ck-sub ck-share">
  ${ckHeader('Share')}
  ${ckHero(STATE.shareHero, 'ck-hero-share')}
  <div class="ck-sharecard">
    <div class="ck-copyrow"><span class="ck-url">${esc(link || '—')}</span><button type="button" class="copy-ic" data-copy-group="share-link" onclick="copyShareLink(this)">Copy</button></div>
    <div class="ck-copyrow"><span class="ck-code">${esc(code || '—')}</span><button type="button" class="copy-ic" data-copy-group="share-code" onclick="copyText('${esc(code)}')">Copy</button></div>
    <p class="ck-note">Share your referral link on social media platforms like Facebook, TikTok, and WhatsApp groups to earn money from home. Commissions can be withdrawn at any time</p>
    <div class="ck-lvtable">${[1, 2, 3].map(n => `<div><b>LV - ${n}</b><b>${rates['l' + n] != null ? rates['l' + n] : 0}%</b></div>`).join('')}</div>
  </div>
</div>`;
}
function paintNetwork(){
  const t = STATE.teamStats || { referralCode:'', commRates:{}, team:{}, totalTeam:0, teamDeposits:0, levelCommission:{} };
  const rates = t.commRates || {}, team = t.team || {}, lc = t.levelCommission || {};
  const level = _activeTeamLevel || 1;
  _activeTeamLevel = level;
  const tabs = [1, 2, 3].map(n => `
    <button class="v-level${level === n ? ' on' : ''}" data-level="${n}" onclick="switchTeamLevel(${n})">
      <b>LV:${n}</b><small>Income ${rates['l' + n] != null ? rates['l' + n] : 0}%</small>
    </button>`).join('');
  const html = `
<div class="ck-sub ck-team v-team">
  ${ckHeader('Team LV.' + level)}
  ${ckHero(STATE.teamHero || STATE.homeBanner, 'ck-hero-team')}
  <div class="ck-stats">
    <div><span>Deposit</span><b>${esc(vMoney(t.teamDeposits))}</b></div>
    <div><span>Team size</span><b>${Number(t.totalTeam) || 0}</b></div>
  </div>
  <div class="ck-lvtabs" style="--i:${level - 1}"><i class="ck-lvpill"></i>${tabs}</div>
  <div id="teamMembersBox"></div>
</div>`;
  $('pageHost').innerHTML = html;
  switchTeamLevel(level); // shows a held list at once and refreshes it if it is old
}

// ── MISSION CENTER — REMOVED ──
// Owner: "remove mission center". The screen, both claim flows and the
// /mission/status fetch that used to run on every boot are gone, and so are
// the three server routes behind them (see server.js) -- two of those
// credited money, so unlinking the button alone would have left a removed
// feature still paying out to anyone who knew the URL.
//
// What deliberately STAYS: the mission_salary / mission_deposit_reward
// labels in TX_TYPE_LABELS. Members who claimed these were really paid, and
// their Records must keep reading properly; dropping the labels would show
// old rows as raw type keys.

// Real bug fixed: these had no guard against firing more than once per tap
// -- unlike every other button in this app (witSubmitBtn, bankSaveBtn,
// etc.) neither disables itself, so a double-registered
// tap (common on touchscreens -- synthetic mouse+touch click events, or an
// actual accidental double-tap) called navigator.share()/clipboard.writeText
// again immediately, which is what the owner saw as "many share requests."
// Keyed by action so tapping copy-code then copy-link a moment apart still
// both work -- only truly rapid repeats of the SAME action are dropped.
const _lastTapAt = {};
function rapidTapGuardOk(key){
  const now = Date.now();
  if (now - (_lastTapAt[key] || 0) < 700) return false;
  _lastTapAt[key] = now;
  return true;
}
// Owner: "think you can see closely how the copied link is, so the copy turns
// to tick."
// Copying confirms ITSELF, on the control that was tapped: the copy icon
// becomes a tick and a labelled button's text becomes "Copied", both reverting
// after a moment. Nothing interrupts.
//
// This is the right answer for copy specifically, and it replaces the alert
// card that copy briefly used. An alert has to be dismissed, and on the
// Referral screen -- where the whole point is to copy and get straight out to
// WhatsApp -- an OK tap between the member and sharing is friction for a result
// they can already see. Every other message in the app still uses the card;
// copy is the one action whose outcome is visible where it happened.
// The owner's own clipboard artwork, replacing the hand-drawn SVG: "l want the
// copy SVG icon to be replaced by that image l made myself." Cut out of the
// JPEG he sent by flood-filling the white PAGE inward from the border -- a
// global white->transparent would have punched holes in the clipboard's own
// white paper, the same trap the spin-wheel cutout hit. Height is set in CSS
// (.url-row .copy-ic img), not here, so the tile and the art stay in step.
var COPY_TICK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
  + 'stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5.2 5.2L20 7"/></svg>';
function flashCopiedOne(btn){
  if (!btn) return;
  const isIconBtn = btn.classList.contains('copy-ic') || btn.classList.contains('mp-copybtn');
  // A copy while the flash is STILL RUNNING restarts it rather than being
  // ignored. It used to return early, which was harmless when each control
  // flashed alone but is a real fault now they are grouped: tapping the icon
  // ~1.5s after the button did nothing, and the tick then disappeared 300ms
  // later on the FIRST tap's timer -- so the second tap read as having failed.
  // The original content is kept from the first flash in _copyBefore, so a
  // restart can never capture 'Copied' (or the tick) as the thing to restore
  // and leave the control permanently stuck on it.
  if (btn._copyRevert) clearTimeout(btn._copyRevert);
  else btn._copyBefore = btn.innerHTML;
  btn.innerHTML = isIconBtn ? COPY_TICK : 'Copied';
  btn.classList.add('copied');
  btn._copyRevert = setTimeout(() => {
    btn.innerHTML = btn._copyBefore;
    btn.classList.remove('copied');
    btn._copyRevert = null;
  }, 1800);
}
// Owner: "why when l copy link with the other icon and shows tick, the button
// which says copy invite link doesn't show copied, yet l wanted it to say it in
// all cases whether clicking copy icon or button."
//
// Two controls, ONE action: the icon and the labelled button on Referral copy
// the same link, so whichever is tapped, both have to acknowledge it. Only the
// tapped one used to, which reads as the other one not having worked.
//
// Grouped by an explicit `data-copy-group`, NOT by "flash everything nearby":
// copyText() is shared with the manual-pay screen's own copy buttons (account
// number, account name), which sit in one container and copy DIFFERENT text --
// a proximity rule would tick the account name when someone copied the number.
// Only controls that copy the same thing carry the same group.
function flashCopied(btn){
  const group = btn && btn.getAttribute && btn.getAttribute('data-copy-group');
  if (!group) return flashCopiedOne(btn);
  const all = document.querySelectorAll('[data-copy-group="' + group + '"]');
  for (let i = 0; i < all.length; i++) flashCopiedOne(all[i]);
}
function writeClipboard(text, btn){
  if (!navigator.clipboard) return notify('Could not copy');
  navigator.clipboard.writeText(text)
    .then(() => ckCopyToast())
    // A failure has nothing visible to show for itself, so it still needs
    // saying -- and that is exactly what the alert card is for.
    .catch(() => notify('Could not copy'));
}
// The button is taken from the event rather than passed in by every call site:
// the markup already routes through onclick, so `this` is the control that was
// tapped, and no template needs editing to opt in.
// A copy shows the grey "Copy successful" box and, lower down, the dark "Copied." pill.
var _ckCopyTimer = null;
function ckCopyToast(){
  notify('Copy successful');
  let pill = $('ckCopied');
  if (!pill) { pill = document.createElement('div'); pill.id = 'ckCopied'; pill.className = 'ck-copied'; pill.textContent = 'Copied.'; document.body.appendChild(pill); }
  pill.classList.add('show');
  if (_ckCopyTimer) clearTimeout(_ckCopyTimer);
  _ckCopyTimer = setTimeout(() => { pill.classList.remove('show'); _ckCopyTimer = null; }, 1400);
}
window.copyText = function(text){
  if (!text || !rapidTapGuardOk('copy:' + text)) return;
  const btn = (typeof event !== 'undefined' && event && event.currentTarget)
    ? event.currentTarget : null;
  writeClipboard(text, btn);
};
// shareReferral() was here and is gone. Owner: "copying invite link just
// copys not sharing" -- the button is labelled COPY INVITE LINK and was
// opening the phone's share sheet instead, so it now goes through copyText()
// like the small copy icon directly above it.
//
// It was also broken in a way the label hid: the button called
// shareReferral() with NO argument, so the shared message read "...sign up
// with my link: undefined". Nobody would have noticed from inside the app --
// the wrong text only appeared after it had already been sent to someone.

// Rebuilt to the owner's Account mockup -- a profile card over a refinery
// photo (the account screen's own 'profilecard' image slot was removed by
// the owner -- see server.js's PERSONALCARE_IMAGE_SLOTS comment -- so the card
// falls back to the shared auth-hero photo via .acct-card's own
// --acct-card-image default) and a plain row list with coloured-circle SVG
// icons replacing the old settings list's coloured squares + PersonalCare raster
// PNGs.
//
// Deliberately NOT built into this round: a per-member profile PHOTO upload
// (the mockup's camera badge) and phone-number editing (the mockup's pencil
// icon) -- both are real new backend features (per-member file storage; a
// changed phone re-derives the synthetic auth email, see phoneToEmail()'s
// own "must match server.js exactly" warning), not a visual swap, and
// nothing this session was asked to build them. The avatar here is a plain
// placeholder glyph until that's actually scoped. Same reasoning for the
// mockup's "Membership Level / VIP 1" card -- there is no tier system
// anywhere in this codebase (thresholds, benefits, what "View Benefits"
// would even show), so it is not invented here; flagged in CLAUDE.md.
function vTileHtml(icon, label, onclick, tone){
  return `<button class="v-tile" onclick="${onclick}"><span class="v-tile-ic ${tone || ''}">${icon}</span><b>${label}</b></button>`;
}
var CK_MENU_ICONS = {
  mail: '<svg viewBox="-8.52 -8.87 471.84 416.77" width="22.2" height="19.6" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 108.8 0.3 C 101.3 1.2, 93.8 7, 90.7 14 C 90.4 14.7, 89.8 15.9, 89.4 16.8 C 88.9 17.9, 88.7 23, 88.6 39.8 C 88.4 61.1, 88.4 61.3, 89.5 62.6 C 91.8 65.6, 96.9 65.7, 99.5 62.7 L 101 61 101 40.6 C 101 18.1, 100.9 18.7, 104.1 15.5 C 105 14.6, 106.5 13.6, 107.5 13.1 C 109.1 12.3, 120.4 12.3, 271.3 12.3 C 422.1 12.3, 433.4 12.3, 435 13.1 C 437.3 14.2, 439.7 16.6, 440.8 18.9 C 441.7 20.7, 441.8 24.4, 441.9 119.8 C 442 196.8, 441.9 219.2, 441.4 221 C 440.6 223.9, 436.6 228, 433.6 228.9 C 432.1 229.3, 426.6 229.5, 414.5 229.5 C 397.7 229.5, 397.4 229.5, 395.8 230.6 C 393.4 232.3, 393 232.9, 392.7 234.7 C 392.3 237, 393.7 239.2, 396.3 240.5 C 398.4 241.4, 399.5 241.5, 415.6 241.5 C 434.1 241.5, 436.1 241.3, 441.2 238.8 C 446.7 236.1, 452.1 229.2, 453.3 223.3 C 453.6 222.1, 453.9 241.3, 454 269.5 C 454.2 296, 454.3 251, 454.2 169.5 C 454 12, 454.1 18.9, 451.7 13.7 C 449.6 9, 444.7 4.3, 440 2.2 C 439.3 1.9, 438.1 1.3, 437.3 0.9 C 436 0.4, 409.9 0.2, 273 0.2 C 183.5 0.2, 109.6 0.2, 108.8 0.3 M 17.3 85.1 C 11.6 87.1, 7.2 90.4, 4 95 C 0.2 100.7, 0.5 90.1, 0.6 212.3 L 0.8 321.8 2.4 325.1 C 4.4 329.1, 9.1 333.7, 13.2 335.8 C 18.6 338.4, 19.8 338.5, 51.9 338.5 C 85 338.5, 83.3 338.3, 86.8 342.1 C 90 345.4, 90 345.7, 90 366.5 C 90 389.2, 90.3 391.3, 94.4 395.7 C 97.6 399.1, 103.5 399.8, 108.5 397.4 C 110.9 396.3, 131.5 379.3, 167.2 348.8 C 169.5 346.8, 173.1 344.5, 175.3 343.5 C 179.3 341.7, 184.7 339.8, 186.8 339.4 C 188.5 339, 213.9 338.7, 266.8 338.5 C 309.4 338.3, 344.9 338, 345.8 337.8 C 354.3 335.6, 360.6 329.6, 363.6 320.8 C 364.1 319.1, 364.3 299.6, 364.3 211.3 L 364.3 103.8 363.1 100.5 C 360.3 93.1, 355.4 88.1, 348.2 85.6 L 345.2 84.5 182 84.6 C 71.8 84.6, 18.3 84.8, 17.3 85.1 M 18.6 97.6 C 16 98.9, 13.4 101.8, 12.6 104.4 C 11.7 107.3, 11.7 315.3, 12.6 318.2 C 13.4 320.9, 17.1 324.7, 19.8 325.6 C 21.3 326.1, 29.2 326.3, 53.3 326.5 C 88.5 326.8, 86.1 326.5, 92 330.5 C 96.4 333.5, 99.3 337.3, 101 342.5 C 101.9 345.5, 102 346.7, 102 365.5 C 102 377.1, 102.2 385.6, 102.5 386 C 102.9 386.7, 103.1 386.7, 104.2 386 C 105.2 385.4, 146.1 351, 147 350 C 147.1 349.9, 150.1 347.4, 153.5 344.5 C 156.9 341.6, 159.9 339.1, 160 339 C 161.7 336.9, 172.4 331.2, 178.1 329.3 C 187 326.4, 182.6 326.5, 264.5 326.5 C 317.2 326.5, 340.7 326.3, 342.6 326 C 346 325.3, 349.4 322.9, 350.9 320 L 352 317.9 352 211.5 C 352 120.7, 351.9 104.9, 351.3 103.4 C 350.4 101.2, 347.8 98.7, 345.3 97.5 C 343.3 96.5, 340.5 96.5, 182 96.5 L 20.8 96.6 18.6 97.6 M 70.7 159.2 C 69.2 160.7, 69 161.2, 69 163.5 C 69 165.9, 69.2 166.3, 70.8 167.8 L 72.6 169.5 182.1 169.5 C 301.1 169.5, 293.3 169.7, 295.2 166.8 C 295.6 166.1, 296 164.5, 296 163.3 C 296 161.4, 295.7 160.8, 294.2 159.3 L 292.5 157.5 182.4 157.5 L 72.4 157.5 70.7 159.2 M 73.4 202.4 C 72.6 202.5, 71.3 203.2, 70.5 204.1 C 69.2 205.4, 69 205.9, 69 208.2 C 69 211.3, 70.4 213.1, 73.4 214 C 76.2 214.8, 289 214.7, 291.6 213.9 C 296.2 212.5, 297.5 207.6, 294.3 204.1 L 292.6 202.3 183.7 202.2 C 123.8 202.2, 74.1 202.2, 73.4 202.4 M 71.7 247.5 C 70.4 248, 68.6 250.3, 68.2 251.8 C 67.8 253.4, 68.8 256.1, 70.3 257.6 L 71.6 258.8 155.5 258.8 C 247.5 258.8, 241.2 259, 242.7 255.7 C 243.7 253.7, 243.7 252.3, 242.7 250.2 C 241.1 246.8, 247.6 247, 155.7 247 C 110.1 247, 72.3 247.3, 71.7 247.5"/></svg>',
  person: '<svg viewBox="-11.16 -11.1 580.2 347.6" width="27.0" height="16.2" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 28.8 0.7 C 16.8 2.8, 6.7 10.9, 2.3 21.9 C -0.1 28, 0 23, 0 149.5 C 0 266.4, 0 267.9, 1 271.8 C 4 283.3, 12.2 292.5, 23.2 296.3 L 27.3 297.8 195.6 297.9 C 306.7 298, 364 297.8, 364 297.5 C 364 297.1, 360.4 292.1, 357.7 288.9 C 357 288, 348.6 288, 193.2 288 L 29.5 288 25.5 286.5 C 18.5 283.8, 12.7 277.2, 10.7 269.7 C 9.7 265.7, 9.6 32.6, 10.7 28.7 C 13.1 19.6, 20.3 12.6, 29.4 10.7 C 34.3 9.7, 456.5 9.7, 461.4 10.7 C 470.3 12.6, 477.6 19.3, 480.2 27.9 C 480.5 29.1, 480.8 43, 481 68.7 L 481.3 107.7 485.9 109 C 488.4 109.7, 490.6 110.2, 490.7 110.1 C 491.3 109.6, 491 31.7, 490.5 28.7 C 488.3 16.9, 480.5 7.2, 469.5 2.7 C 462.4 -0.2, 477.1 0, 245.1 0.1 C 79.4 0.1, 31.5 0.2, 28.8 0.7 M 103.2 60.8 C 92.8 63.1, 82.9 69.3, 76.2 77.8 C 65.9 90.6, 63.2 108.4, 69.1 124 C 74.6 138.3, 87.2 149.4, 102.3 153.1 C 107.9 154.5, 117.9 154.6, 123.4 153.4 C 138.7 149.9, 151.8 138.7, 157.4 124.3 C 160 117.4, 160.3 115.9, 160.2 107 C 160.2 97.8, 159.5 94.2, 156.3 87.2 C 150.5 74.7, 138.7 64.8, 125.5 61.2 C 121.2 60.1, 107.6 59.8, 103.2 60.8 M 228.6 65.9 C 227.2 66.1, 225 68.8, 225 70.3 C 225 72.2, 226.4 74.5, 227.8 75 C 228.6 75.3, 270.8 75.5, 340.5 75.5 L 451.9 75.5 453.5 74.2 C 454.7 73.2, 455 72.5, 455 70.9 C 455 69.8, 454.8 68.5, 454.5 67.9 C 453.1 65.4, 458.8 65.5, 340.1 65.6 C 279.4 65.6, 229.3 65.7, 228.6 65.9 M 226.7 119.7 C 224.2 122.2, 224.5 125.4, 227.5 127.2 C 228.8 127.9, 235.1 128, 307.3 128 L 385.6 128 387.1 126.8 C 388.5 125.6, 396 120.9, 398.6 119.5 C 399.4 119.1, 400 118.6, 400 118.4 C 400 118.2, 361.4 118, 314.2 118 L 228.4 118 226.7 119.7 M 443.3 120.8 C 430.8 122.4, 421.2 125.2, 410.8 130.2 C 382.6 143.8, 362.3 169.1, 355.3 199.3 C 353.2 208.1, 352.8 212.3, 352.8 223 C 352.8 233.5, 353.3 238.1, 355.5 247.3 C 363.5 280.9, 389.3 308.9, 422.5 320 C 464.5 334.1, 511.1 319.6, 537.5 284.3 C 546.9 271.5, 552.8 258.3, 556.3 241.6 C 558.6 230.4, 558.4 214.4, 555.7 201.2 C 554.9 197, 554.8 196.7, 552.5 189.5 C 545.8 169, 530.8 149.7, 511.8 137 C 492.3 124, 466.1 117.8, 443.3 120.8 M 444 135.8 C 424.3 138.4, 406.7 147.2, 393.2 161.1 C 379.3 175.2, 371.8 189.9, 368.4 209.5 C 367.6 214.4, 367.6 231.1, 368.4 235.8 C 371.5 252.5, 377.2 265.6, 386.9 277.5 C 392.8 284.9, 403.5 294.2, 410.3 298 C 421.3 304.2, 429.2 307.1, 441 309.4 C 447.8 310.7, 463.6 310.5, 471 309.1 C 483.2 306.6, 496 301.3, 505.5 294.6 C 511.3 290.5, 521.8 280.2, 525.9 274.7 C 529.1 270.3, 532.7 264.2, 534.5 260.3 C 535.1 258.9, 535.9 257.1, 536.3 256.3 C 537.7 253.2, 539 249.1, 540.2 244.3 C 546 221.6, 542.7 198.5, 530.8 178.3 C 512.9 148.1, 478.2 131.1, 444 135.8 M 74 151.4 C 64.8 157.5, 55.3 167.2, 47.9 178.1 C 36.1 195.6, 28 222.2, 28 243.4 L 28 248.5 113.5 248.5 L 199 248.5 199 245.8 C 199 242.6, 198.2 233.6, 197.5 228.5 C 194 205, 185.2 184.7, 171.1 168 C 165.8 161.7, 158.3 154.9, 152.9 151.6 L 151 150.4 148.1 152.6 C 128 168.1, 99.7 168.3, 79.4 153.2 C 75.3 150.2, 75.7 150.3, 74 151.4 M 227.7 171 C 224.8 172.1, 224.2 176.1, 226.5 178.6 L 227.9 180.3 286.5 180.3 C 338.1 180.3, 345.2 180.2, 345.6 179.5 C 346.9 177.1, 349.4 171, 349.1 170.8 C 348.7 170.3, 228.9 170.5, 227.7 171 M 449.7 171.6 C 444.1 173.2, 443.4 181.7, 448.6 184.2 C 452.3 185.9, 456.8 184.9, 458.3 181.9 C 460.3 178.1, 459.1 174.4, 455.2 172.1 C 453.1 170.9, 452.1 170.8, 449.7 171.6 M 449.3 209 C 441.6 209.6, 439.3 210.1, 439.1 211.1 C 438.9 212, 439.5 212.2, 443.7 212.8 C 446.9 213.2, 448.7 214.9, 449.4 218.4 C 450.1 221.5, 450.2 250, 449.5 260.9 C 449 269.3, 448.8 269.7, 444.2 270.6 C 440 271.3, 438.9 271.9, 439.1 272.9 C 439.3 273.7, 440.2 273.7, 451.5 273.6 C 458.2 273.5, 465.2 273.7, 467 273.9 C 470.6 274.4, 471.5 274.2, 471.5 273.2 C 471.5 272.2, 470.2 271.7, 466.9 271.3 C 463.1 270.8, 461.2 269.3, 460.8 266.4 C 460.6 265.2, 460.4 251.8, 460.4 236.5 L 460.3 208.8 457.8 208.7 C 456.4 208.7, 452.6 208.8, 449.3 209 M 226.5 224.5 C 225.6 225.3, 225 226.5, 225 227.2 C 225 228.9, 226.2 231.3, 227.5 232 C 228.3 232.4, 337.3 232.8, 337.8 232.4 C 337.9 232.3, 337.8 230.1, 337.7 227.6 L 337.4 223 282.6 223 L 227.9 223 226.5 224.5"/></svg>',
  income: '<svg viewBox="1.73 1.43 54.23 55.68" width="20.5" height="21.1" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M52.0 55.9C51.8 55.8 51.3 55.4 50.8 54.9C50.3 54.4 49.9 54.0 49.8 54.0C49.7 54.0 49.2 53.5 48.7 53.0C47.6 51.9 47.5 51.9 46.9 52.1C46.8 52.2 46.6 52.4 46.6 52.4C46.5 52.7 46.0 52.9 45.4 53.0C45.0 53.1 44.4 53.2 44.0 53.3C43.2 53.6 41.6 53.6 41.0 53.4C40.7 53.2 39.2 52.9 38.9 52.9C38.9 52.9 38.7 52.7 38.5 52.5C38.1 52.2 37.9 52.1 37.4 52.0C36.9 51.9 36.8 51.8 36.1 51.1C35.6 50.7 35.2 50.2 35.0 49.9C34.9 49.7 34.6 49.3 34.5 49.0C34.3 48.8 34.1 48.3 34.0 48.0C33.9 47.7 33.6 47.3 33.5 47.1C33.2 46.7 33.1 46.6 33.1 45.8C33.0 43.9 33.1 42.7 33.3 42.1C33.5 41.7 33.5 41.5 33.4 41.1C33.4 40.5 33.4 40.5 34.1 39.8C34.7 39.3 34.8 39.1 34.9 38.6C35.2 37.8 35.4 37.4 36.0 37.1C36.2 37.0 36.6 36.8 36.7 36.6C36.9 36.5 37.3 36.3 37.5 36.1C37.8 36.0 38.2 35.7 38.5 35.5C38.7 35.3 39.0 35.1 39.3 35.0C39.5 35.0 39.8 34.9 40.0 34.9C40.2 34.8 40.6 34.8 41.0 34.8C41.5 34.8 41.9 34.7 42.3 34.5C43.1 34.3 43.2 34.3 43.9 34.7C44.3 35.0 44.4 35.0 45.1 35.0C45.9 35.0 46.1 35.1 46.6 35.6C46.9 35.8 47.2 35.9 47.6 36.0C48.1 36.1 48.2 36.2 48.9 36.8C49.3 37.3 49.8 37.8 49.9 38.0C50.0 38.2 50.3 38.7 50.5 39.0C50.8 39.3 51.1 40.1 51.4 41.1C52.1 43.1 52.2 44.5 51.8 45.7C51.6 46.3 51.5 46.6 51.6 46.9C51.6 47.2 51.6 47.4 51.3 48.0C50.6 49.3 50.7 49.3 51.6 50.3C52.0 50.7 52.5 51.1 52.7 51.2C53.8 52.0 53.9 52.1 54.5 53.0C55.1 53.9 55.0 54.6 54.2 55.3C53.5 56.0 52.5 56.2 52.0 55.9ZM5.2 51.4C5.1 51.3 4.8 51.1 4.5 51.0C4.0 50.8 3.4 50.0 3.0 49.1C2.8 48.6 2.8 48.5 2.8 27.3C2.9 15.5 2.9 5.6 3.0 5.1C3.0 4.2 3.1 4.2 3.5 3.8C3.7 3.6 4.0 3.3 4.1 3.1C4.4 2.8 4.4 2.8 5.0 2.8C5.4 2.8 5.8 2.7 6.0 2.6C6.4 2.5 9.0 2.5 28.5 2.5C50.5 2.5 50.5 2.5 50.9 2.7C51.2 2.9 51.5 3.0 51.6 3.0C51.9 3.1 52.4 3.7 52.8 4.5C53.0 4.8 53.0 5.1 53.0 19.3C53.0 32.8 53.0 33.8 52.8 34.0C52.5 34.4 52.0 34.2 51.6 33.6C51.0 32.9 50.0 32.1 49.5 32.0C48.8 31.9 48.5 31.7 48.3 31.2C48.2 30.9 48.2 29.5 48.1 19.4C48.1 6.1 48.2 7.7 47.9 7.4C47.6 7.1 8.4 7.1 8.1 7.4C8.0 7.5 7.9 7.7 7.9 7.8C7.9 7.9 7.9 16.6 7.9 27.1C7.9 44.9 7.9 46.5 8.1 46.7C8.1 46.7 12.6 46.8 18.1 46.8C27.9 46.9 27.9 46.9 28.4 47.1C28.8 47.3 29.0 47.7 29.0 48.3C29.0 48.7 29.2 49.2 29.6 49.5C30.2 50.2 30.4 51.0 30.0 51.3C29.6 51.6 5.6 51.6 5.2 51.4ZM42.7 49.4C43.0 49.2 43.4 49.2 43.8 49.2C44.7 49.2 44.9 49.0 46.0 47.9C46.7 47.2 47.0 46.8 47.1 46.5C47.2 46.2 47.4 45.7 47.6 45.3C47.7 44.9 47.8 44.5 47.8 44.0C47.8 43.5 47.7 43.1 47.6 42.7C47.4 42.3 47.2 41.8 47.1 41.5C47.0 41.2 46.8 40.8 46.1 40.2C45.1 39.1 45.1 39.1 44.3 39.0C43.9 38.9 43.4 38.8 43.1 38.7C42.5 38.5 42.5 38.5 41.9 38.7C41.6 38.8 41.1 38.9 40.7 39.0C39.9 39.1 40.0 39.1 38.7 40.4C37.5 41.5 37.5 41.5 37.5 42.1C37.5 42.4 37.4 42.8 37.4 43.0C37.2 43.3 37.2 43.7 37.2 44.5C37.2 45.6 37.2 45.7 37.5 46.0C37.6 46.2 37.9 46.5 37.9 46.7C38.0 46.9 38.5 47.4 39.0 47.9C39.7 48.7 39.9 48.8 40.4 49.0C40.7 49.1 41.1 49.2 41.4 49.4C41.8 49.7 41.9 49.7 42.7 49.4ZM17.9 36.0C17.3 35.8 17.0 35.4 17.0 34.9C17.0 34.2 17.0 34.2 17.7 33.6L18.4 33.1L22.9 33.1C27.9 33.1 28.1 33.1 28.6 33.6C29.1 34.2 29.6 35.2 29.5 35.5C29.4 35.8 29.3 35.8 28.2 36.0C27.1 36.3 18.6 36.3 17.9 36.0ZM13.2 35.8C12.9 35.5 12.7 34.7 12.9 34.3C13.1 33.9 14.2 33.4 14.5 33.5C15.2 33.7 15.5 35.2 15.0 35.7C14.6 36.1 13.5 36.1 13.2 35.8ZM13.4 30.5C12.7 30.1 12.6 28.8 13.2 28.2C13.4 28.0 14.4 27.9 14.8 28.1C15.2 28.3 15.5 28.9 15.5 29.3C15.5 29.7 15.4 29.8 14.6 30.2C13.6 30.7 13.7 30.6 13.4 30.5ZM17.3 30.4C17.0 30.0 16.9 28.6 17.1 28.3C17.5 27.8 17.8 27.8 30.1 27.8C43.3 27.8 42.7 27.8 43.2 28.6C43.8 29.4 43.6 29.7 42.4 30.2C41.6 30.5 41.6 30.5 29.6 30.5C18.6 30.5 17.5 30.5 17.3 30.4ZM13.3 23.3C12.8 22.8 12.8 22.8 12.8 19.0C12.8 15.2 12.9 14.4 13.3 14.0C13.5 13.7 42.4 13.7 42.8 14.0C43.4 14.5 43.5 15.0 43.5 18.9C43.5 23.1 43.6 22.8 42.2 23.3C41.5 23.5 41.5 23.5 27.5 23.5C13.5 23.6 13.5 23.6 13.3 23.3ZM40.2 20.6C40.7 20.4 40.8 20.1 40.8 18.4C40.8 16.9 40.8 16.9 40.5 16.6C40.3 16.4 40.2 16.4 39.9 16.4C39.7 16.5 34.3 16.5 27.9 16.5L16.2 16.6L15.9 16.9C15.6 17.2 15.5 17.2 15.5 18.3C15.5 19.9 15.8 20.6 16.5 20.8C16.7 20.8 22.0 20.8 28.4 20.8C38.4 20.8 40.0 20.8 40.2 20.6Z"/></svg>',
  deposit: '<svg viewBox="2.22 1.98 42.81 38.63" width="21.9" height="19.8" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M35.0 39.5C34.5 39.2 34.5 39.2 33.8 39.2C32.6 39.3 29.4 37.0 29.1 35.7C29.0 35.4 28.8 35.0 28.6 34.7C28.4 34.3 28.2 33.8 28.1 32.8C27.8 31.5 27.8 31.5 28.0 30.5C28.1 29.9 28.2 29.4 28.2 29.1C28.1 28.9 28.1 28.6 28.2 28.5C28.3 28.1 29.1 27.1 29.5 26.8C29.7 26.7 29.9 26.4 30.0 26.2C30.4 25.5 31.7 24.2 32.3 24.1C32.6 24.0 33.0 23.8 33.2 23.7C33.6 23.4 33.7 23.4 34.1 23.5C34.4 23.5 34.7 23.5 34.9 23.4C35.2 23.3 35.7 23.2 36.4 23.2C37.5 23.2 37.5 23.2 38.0 23.5C38.4 23.8 38.6 23.8 39.0 23.8C39.6 23.8 39.9 23.9 40.6 24.5C40.9 24.8 41.2 25.0 41.4 25.1C41.6 25.3 41.8 25.5 42.0 25.7C42.1 26.0 42.5 26.4 42.8 26.8C43.7 27.6 43.7 27.6 44.0 29.3C44.4 31.5 44.2 34.1 43.5 35.1C43.3 35.3 43.0 35.8 42.9 36.0C42.7 36.2 42.1 37.0 41.4 37.7C40.1 38.9 40.1 38.9 39.4 39.0C39.0 39.1 38.4 39.2 38.2 39.3C37.9 39.4 37.4 39.5 37.1 39.5C36.7 39.5 36.3 39.6 36.2 39.6C35.8 39.9 35.4 39.8 35.0 39.5ZM11.7 38.2C11.3 38.1 10.9 38.0 10.8 38.0C10.6 38.0 10.1 37.9 9.6 37.8C8.7 37.7 8.7 37.7 7.9 36.9C7.3 36.4 7.0 36.2 6.6 36.0C6.0 35.8 6.0 35.7 5.4 34.8C5.1 34.3 4.6 33.6 4.4 33.4C3.9 32.8 3.8 32.6 3.8 32.0C3.8 31.5 3.7 31.4 3.5 31.0C3.1 30.5 3.1 29.8 3.1 20.4C3.0 11.9 3.0 11.9 3.3 11.3C3.5 10.7 3.5 10.5 3.5 10.1C3.4 9.8 3.4 9.6 3.7 9.2C3.8 8.9 4.0 8.5 4.1 8.2C4.1 8.0 4.4 7.7 4.5 7.4C4.7 7.2 5.0 6.8 5.2 6.4C5.6 5.8 6.1 5.3 6.5 5.1C6.7 5.1 7.1 4.8 7.5 4.5C7.8 4.2 8.2 4.0 8.2 4.0C8.2 4.0 8.5 3.8 8.8 3.6C9.3 3.2 9.4 3.2 10.0 3.2C10.3 3.2 11.0 3.1 11.6 3.0C12.6 2.8 12.9 2.8 20.3 2.8C30.8 2.9 31.0 2.9 32.2 4.2C32.7 4.6 32.9 4.8 33.3 5.0C33.8 5.1 34.7 5.9 35.0 6.5C35.1 6.6 35.3 6.9 35.5 7.2C35.7 7.4 35.9 7.7 36.0 8.0C36.1 8.2 36.3 8.6 36.5 8.9C36.8 9.3 36.8 9.4 36.8 10.0C36.8 10.3 36.9 11.0 37.0 11.6C37.3 12.9 37.3 19.2 37.0 20.1C36.8 21.0 36.0 21.2 35.5 20.5C35.3 20.2 35.2 20.1 35.2 16.0C35.1 12.6 35.1 11.7 35.0 11.2C34.9 10.9 34.8 10.4 34.8 10.0C34.8 9.5 34.8 9.4 34.5 9.1C34.3 9.0 34.1 8.7 34.0 8.6C33.9 8.4 33.7 8.0 33.4 7.8C33.2 7.5 33.0 7.3 33.0 7.2C33.0 6.9 32.2 6.2 31.5 6.0C31.1 5.9 30.7 5.7 30.4 5.4C29.8 4.9 29.5 4.9 20.3 4.8C12.5 4.8 12.5 4.8 11.2 5.1C10.4 5.2 9.8 5.3 9.8 5.4C9.7 5.4 9.1 5.8 8.4 6.2C7.4 6.9 7.2 7.1 7.1 7.4C6.7 8.3 6.6 8.5 6.0 8.9C5.5 9.4 5.5 9.4 5.5 10.2C5.4 10.6 5.3 11.2 5.2 11.5C5.0 12.1 5.0 12.1 5.0 20.6C5.1 30.3 5.1 30.5 5.5 31.0C5.7 31.3 5.9 31.7 6.0 31.9C6.1 32.2 6.2 32.6 6.4 32.9C6.5 33.1 6.8 33.5 6.9 33.7C7.2 34.3 7.9 34.9 8.3 35.0C8.9 35.1 9.2 35.2 9.6 35.6C10.0 35.9 10.1 35.9 10.9 36.0C11.7 36.0 11.9 36.1 12.2 36.3C12.5 36.5 12.5 36.5 18.4 36.5C21.7 36.5 24.6 36.5 24.8 36.4C25.8 36.3 26.6 37.3 26.0 37.9C25.3 38.5 25.3 38.5 18.5 38.5C12.2 38.5 12.2 38.5 11.7 38.2ZM36.1 37.6C36.3 37.6 36.7 37.5 37.2 37.5C38.1 37.4 38.8 37.2 39.3 36.7C39.5 36.5 39.9 36.2 40.2 36.0C40.6 35.8 40.9 35.5 41.0 35.3C41.1 35.1 41.3 34.7 41.5 34.5C42.1 33.7 42.3 33.1 42.2 31.6C42.2 30.0 42.0 29.2 41.6 28.6C41.4 28.3 41.2 27.9 41.1 27.7C40.9 27.3 40.8 27.2 40.5 27.0C40.2 26.9 39.9 26.6 39.8 26.4C39.6 26.2 39.3 26.1 39.0 26.0C38.8 25.9 38.3 25.7 38.1 25.5C37.5 25.2 37.5 25.2 36.5 25.2C35.8 25.2 35.2 25.3 35.0 25.4C34.8 25.4 34.4 25.5 34.1 25.5C33.4 25.5 33.2 25.6 32.7 26.2C32.6 26.4 32.2 26.8 31.9 26.9C31.3 27.3 31.2 27.4 31.0 28.1C30.9 28.4 30.7 28.8 30.5 29.0C30.1 29.6 30.0 30.0 30.0 31.4C30.0 33.6 30.2 34.3 31.3 35.3C33.3 37.3 33.2 37.2 34.0 37.2C34.6 37.2 34.7 37.2 35.0 37.5C35.4 37.8 35.7 37.9 36.1 37.6ZM35.3 33.3C35.0 33.0 35.0 33.0 35.0 30.7C35.0 29.5 35.0 28.3 35.0 28.1C35.2 27.4 35.8 27.3 36.4 27.8C36.8 28.2 36.8 28.2 36.8 29.6C36.9 31.0 36.9 31.0 37.1 31.3C37.4 31.5 37.4 31.5 38.9 31.5C40.6 31.4 40.7 31.5 40.9 32.1C41.0 32.5 40.8 33.0 40.5 33.2C40.5 33.2 39.7 33.2 38.9 33.2C37.8 33.2 37.3 33.2 36.8 33.3C36.0 33.6 35.7 33.5 35.3 33.3ZM10.0 28.6C9.6 28.2 9.6 27.6 10.0 27.2C10.3 27.0 10.3 27.0 17.6 27.0C24.5 27.0 24.9 27.0 25.2 27.2C25.5 27.4 25.7 27.9 25.7 28.2C25.5 28.8 25.7 28.8 17.7 28.8C10.3 28.8 10.3 28.8 10.0 28.6ZM10.2 21.8C9.6 21.5 9.3 20.6 9.7 20.2C9.9 20.1 10.2 20.1 19.2 20.1C28.4 20.1 28.4 20.1 28.6 20.3C29.0 20.6 29.0 21.4 28.6 21.7C28.4 21.9 28.4 21.9 19.4 22.0C11.6 22.0 10.4 22.0 10.2 21.8ZM9.7 14.9C9.0 14.7 8.9 13.8 9.4 13.3C9.6 13.1 9.6 13.1 20.1 13.0C31.1 13.0 31.4 13.0 31.7 13.3C32.0 13.6 32.0 14.4 31.6 14.7C31.4 14.9 31.4 14.9 20.7 15.0C14.8 15.0 9.8 14.9 9.7 14.9Z"/></svg>',
  withdraw: '<svg viewBox="1.87 1.88 52.09 58.45" width="19.7" height="22.1" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M7.4 59.2C7.4 59.1 6.8 59.0 6.2 58.9C4.7 58.7 4.4 58.6 4.0 57.9C3.9 57.6 3.7 57.2 3.5 57.1C3.3 56.8 3.2 56.7 3.2 55.9C3.1 55.4 3.1 44.8 3.0 32.2C3.0 5.3 2.8 8.0 4.3 6.7C5.3 5.8 6.5 5.3 8.1 5.2C9.8 5.1 10.0 5.2 10.0 6.7C10.0 8.0 10.0 7.9 8.2 8.0C6.4 8.1 6.2 8.1 6.0 9.0C5.7 9.7 5.7 55.4 6.0 55.9C6.3 56.6 5.1 56.6 20.4 56.5C29.6 56.5 34.3 56.5 34.5 56.6C35.0 56.8 35.2 58.5 34.8 59.0C34.5 59.2 34.5 59.2 21.0 59.2C13.5 59.2 7.4 59.2 7.4 59.2ZM46.0 56.8C45.8 56.8 45.2 56.2 45.2 56.0C45.1 55.7 45.3 55.2 45.4 55.2C45.6 55.2 49.0 51.7 49.0 51.6C49.0 51.2 48.9 51.2 43.1 51.2C37.5 51.2 37.5 51.2 37.3 51.0C36.9 50.6 36.9 49.6 37.3 49.3C37.4 49.2 38.6 49.2 42.7 49.2C47.4 49.2 48.0 49.2 48.3 49.1C48.7 48.8 48.6 48.4 48.0 47.9C46.9 46.9 45.0 45.0 44.9 44.7C44.8 44.5 44.8 44.4 44.9 44.2C45.1 44.0 46.0 43.5 46.3 43.5C46.6 43.5 52.7 49.7 52.8 50.1C52.9 50.4 52.8 50.7 52.4 50.9C52.3 51.0 52.0 51.3 51.9 51.5C51.8 51.6 51.6 51.8 51.6 51.8C51.5 51.8 50.4 52.9 49.0 54.3C46.5 56.8 46.4 56.9 46.0 56.8ZM47.6 38.1C47.5 38.1 47.4 37.9 47.3 37.8C47.2 37.7 47.2 33.5 47.2 23.5C47.2 9.4 47.2 9.4 46.9 9.0C46.3 8.1 46.1 8.1 44.6 8.0C42.8 7.9 42.8 7.9 42.8 6.7C42.8 5.8 42.9 5.5 43.2 5.3C43.5 5.1 45.6 5.2 46.0 5.4C46.2 5.4 46.6 5.5 46.9 5.5C47.5 5.5 47.5 5.5 48.5 6.5C50.2 8.1 50.0 6.4 50.0 23.5C50.0 40.0 50.2 38.2 48.7 38.2C48.2 38.2 47.8 38.1 47.6 38.1ZM13.6 34.9C13.2 34.7 13.1 34.4 13.2 33.5C13.4 32.1 11.8 32.3 27.1 32.2C34.9 32.2 40.4 32.2 40.6 32.2C40.9 32.4 41.0 32.8 41.0 33.8C41.0 35.1 42.7 35.0 27.2 35.0C19.7 35.0 13.8 34.9 13.6 34.9ZM14.3 24.1C13.8 23.8 13.7 23.1 13.9 22.2C14.1 21.5 13.5 21.5 23.0 21.5C31.7 21.5 31.7 21.5 32.1 21.7C32.6 22.0 32.9 22.5 32.9 23.0C32.9 23.5 32.6 24.0 32.3 24.1C31.9 24.3 14.6 24.2 14.3 24.1ZM16.6 12.5C16.5 12.5 16.3 12.4 16.2 12.3C16.1 12.2 15.8 12.1 15.6 12.0C15.2 11.9 14.3 11.1 14.1 10.7C14.0 10.6 14.0 9.3 14.0 7.9C14.0 5.2 14.0 5.2 14.2 4.9C14.4 4.7 14.7 4.3 14.9 3.9C15.3 3.4 15.5 3.2 15.7 3.1C15.9 3.0 19.0 3.0 26.4 3.0C36.8 3.0 36.8 3.0 37.1 3.2C37.3 3.4 37.7 3.7 38.1 3.9C39.1 4.6 39.1 4.7 39.1 7.5C39.1 10.3 39.1 10.8 38.5 11.5C37.9 12.1 37.6 12.2 36.9 12.2C36.5 12.2 36.1 12.3 35.9 12.3C35.6 12.5 34.1 12.5 26.1 12.5C20.9 12.5 16.6 12.5 16.6 12.5ZM35.8 9.8C36.5 9.8 36.6 9.7 36.5 8.0C36.5 6.7 36.5 6.5 36.3 6.3C35.9 5.8 36.1 5.8 26.4 5.8C15.7 5.8 16.8 5.6 16.8 7.8C16.8 9.3 16.9 9.6 17.3 9.8C17.5 9.8 21.5 9.8 35.8 9.8Z"/></svg>',
  about: '<svg viewBox="-19.61 -19.97 1040.62 1039.74" width="20.8" height="20.8" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 466.6 1.1 C 372.7 7.1, 279.6 41.4, 202.8 98.2 C 174.7 119, 138.2 153.4, 117 179 C 51.2 258.3, 13.7 347.3, 2.3 451 C 0.2 470.6, -0.1 523.5, 1.8 542 C 8.2 602.7, 22.9 655.4, 48.6 710.2 C 52.7 718.9, 56 726.5, 56 727.3 C 56 728, 43.6 772.9, 28.4 827 L 0.7 925.5 0.7 936.5 C 0.7 944.8, 1.2 949, 2.7 953.7 C 11.9 981.8, 39.7 1001.7, 67 999.6 C 72.3 999.2, 89.3 994.9, 125 985 C 228.2 956.2, 246.8 951, 259 947.5 C 265.9 945.6, 272.3 944, 273.3 944 C 274.2 944, 279.5 946.2, 285 949 C 335.9 974.6, 398.4 992.3, 458.5 998.2 C 477.6 1000.1, 529.6 999.8, 549 997.6 C 652.6 986.3, 741.6 948.8, 821.5 882.6 C 836.9 869.8, 869.8 836.9, 882.6 821.5 C 942 749.8, 979 669.2, 993.4 580 C 996.5 561.4, 999 537.6, 999 528.1 C 999 524.3, 999.5 520.8, 1000 520.5 C 1000.6 520.1, 1001 511.6, 1001 498.2 C 1001 483.8, 1000.6 477, 1000 478 C 999.3 479, 999 477.3, 999 472.2 C 999 468.2, 998.3 458.3, 997.5 450.2 C 987 349.3, 948.5 258, 883 179 C 869.7 162.9, 837.1 130.3, 821 117 C 720.1 33.3, 596.4 -7.2, 466.6 1.1 M 475.5 75.6 C 432.1 78.9, 396.9 85.8, 361.3 98.1 C 186.5 158.4, 70.1 326, 75.4 510 C 77.2 576.5, 91.1 631.4, 121.3 692 L 132.5 714.5 132.4 725 C 132.4 735.3, 132.1 736.4, 121.1 775 C 95.4 865.8, 80.9 918.2, 81.4 918.7 C 81.8 919.1, 122.2 908, 238.5 875.5 C 280.6 863.7, 277.6 863.6, 308 878.7 C 331.9 890.6, 343.6 895.6, 364.5 902.7 C 446.7 930.6, 539.5 932.2, 623 906.9 C 772.7 861.7, 885.6 737.7, 916.4 584.9 C 950.7 414.6, 879.8 242.5, 735.7 146.1 C 679.7 108.7, 616 85.6, 546 77.5 C 533.2 76, 486.7 74.7, 475.5 75.6 M 486.7 226.9 C 476.4 231, 467.3 240.7, 464.5 250.5 C 463.2 254.9, 463 277.1, 463.2 414.5 L 463.5 573.5 466.3 579.2 C 469.8 586.3, 476.7 593.2, 483.9 596.8 C 488.9 599.2, 490.6 599.5, 500 599.5 C 509.4 599.5, 511.1 599.2, 516.1 596.8 C 523.1 593.3, 530.3 586.1, 533.8 579 L 536.5 573.5 537 419 C 537.3 334, 537.2 261.4, 536.8 257.6 C 535.5 245.1, 527.6 233.9, 516.1 228.2 C 508.6 224.6, 494.1 223.9, 486.7 226.9 M 0.4 499.5 C 0.4 511.6, 0.6 516.4, 0.7 510.2 C 0.9 504, 0.9 494.1, 0.7 488.2 C 0.6 482.3, 0.4 487.4, 0.4 499.5 M 488.3 676.4 C 470.5 680.7, 456.2 695.1, 451.5 713.5 C 443.7 743.9, 468.2 775, 500 775 C 526.9 775, 550 751.9, 550 725 C 550 702.1, 532.7 680.8, 510.2 676.1 C 503.5 674.7, 494.9 674.8, 488.3 676.4"/></svg>',
  download: '<svg viewBox="-7.98 -8.18 370.81 425.36" width="19.5" height="22.3" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 27.6 0.2 C 27.5 0.3, 26.7 0.5, 25.8 0.6 C 20.5 1.1, 13.6 4.7, 9.1 9.2 C 5.4 13, 3.3 16.6, 1.2 22.4 L 0.2 25.5 0.2 204.3 C 0.2 375.2, 0.2 383.3, 0.8 385.2 C 1.6 387.9, 3.2 391.8, 4.6 394 C 7.8 399.6, 14.5 405, 20.8 407.3 C 26 409.1, 21.3 409, 112.5 409 C 194.3 409, 196.6 409, 199.5 408.4 C 205.6 407, 210.6 404.4, 214.8 400.4 C 220.1 395.2, 222.8 390.2, 224.2 383.1 C 224.9 379.5, 224.9 352.9, 224.2 351.3 C 222.3 346.7, 215.6 345.6, 212.4 349.3 C 210.6 351.4, 210.6 351.4, 210.4 366.5 C 210.3 381.9, 210.2 382.7, 208.1 386.3 C 206.1 389.6, 200.4 394, 198.1 394 C 197.7 394, 197 394.2, 196.4 394.5 C 195.5 395, 185.9 395, 112 394.9 C 50 394.9, 28.3 394.7, 27.7 394.5 C 27.2 394.2, 26.2 393.9, 25.5 393.7 C 21.1 392.5, 16.6 387.7, 14.9 382.5 C 14.4 381, 14.3 367.1, 14.4 204 L 14.5 27.2 15.3 25.3 C 16.9 21.3, 20.9 17.1, 24.4 15.8 C 25.4 15.4, 26.7 14.9, 27.3 14.6 C 28.3 14.2, 40.9 14.2, 111.5 14.1 C 202.1 14, 195.4 13.8, 200.1 15.7 C 204.2 17.4, 208 21.5, 209.6 25.9 C 210.1 27.4, 210.2 32.4, 210.3 84.2 C 210.5 131.3, 210.6 141, 211 142 C 211.7 143.8, 213.5 145.5, 215.6 146.3 C 217.4 147, 217.5 147, 219.2 146.5 C 221.4 145.8, 223.2 144.3, 224 142.5 C 224.6 141.2, 224.7 138.9, 224.7 84.8 C 224.7 30.9, 224.6 28.3, 224 25.5 C 223.2 21.6, 222.3 19, 220.9 16.6 C 220.3 15.5, 219.7 14.3, 219.4 13.9 C 218.1 11.5, 212.2 5.9, 209.4 4.4 C 204.5 1.8, 203.3 1.4, 199 0.5 C 196.8 0.1, 186.5 0, 112.1 0 C 65.7 0, 27.7 0.1, 27.6 0.2 M 87.9 25.5 C 84 26.9, 82.1 30.4, 83 34.5 C 83.5 36.7, 84.5 38, 86.6 39.3 L 88.2 40.2 112.3 40.2 C 135.8 40.2, 136.5 40.1, 137.7 39.5 C 139.6 38.4, 140.1 37.9, 141 35.8 C 142.1 33.5, 142.2 32.8, 141.5 30.4 C 140.9 28.5, 139.5 26.7, 137.7 25.8 C 136.6 25.2, 135.1 25.2, 112.8 25.1 C 93.7 25, 88.9 25.1, 87.9 25.5 M 234.8 162.4 C 229.6 162.7, 226.3 163.4, 220.9 165 C 209.7 168.5, 200 174.6, 190.8 183.9 L 187.4 187.4 182.4 187 C 165.5 185.7, 149.1 191.6, 137 203.4 C 132.8 207.5, 128.4 213.5, 126.2 218.2 C 123.6 223.6, 123.5 224, 122.4 228.2 C 120.7 234.1, 120.5 236, 120.5 242.8 C 120.5 249.7, 120.9 252.2, 122.5 257.8 C 122.8 258.9, 123.1 260.2, 123.2 260.7 C 123.3 261.1, 124 262.6, 124.7 264 C 125.3 265.4, 126 266.9, 126.2 267.3 C 126.3 267.8, 127.4 269.7, 128.6 271.7 C 134.5 281.1, 142.8 288.6, 152.3 293 L 155.5 294.5 172.1 294.6 C 190.6 294.7, 189.8 294.8, 192.2 292.3 C 193.6 290.8, 194 289.7, 194 287.3 C 194 284.4, 192.7 282.4, 190 281.2 L 188.1 280.3 173.3 280.3 L 158.6 280.3 156.8 279.4 C 150.1 275.7, 143.4 269.3, 140.4 263.7 C 138.6 260.4, 137.3 257.7, 137.3 257.3 C 137.3 257.1, 137.1 256.5, 136.8 256.1 C 135.5 253.6, 134.1 244.3, 134.5 240.2 C 136 225.1, 144.5 212.6, 157.8 205.9 C 162.2 203.6, 162.5 203.5, 167.3 202.3 C 171.3 201.3, 171.8 201.2, 177.7 201.2 C 183 201.2, 184.3 201.3, 187 201.9 C 189.6 202.6, 190.3 202.7, 191.7 202.3 C 193.9 201.8, 194.5 201.3, 198.2 197 C 202.4 192.3, 204.7 190.1, 208.4 187.3 C 215.3 182.2, 222.9 178.7, 230.5 177.2 C 234.8 176.4, 244.2 176.2, 248.3 177 C 256.2 178.3, 264 181.7, 270.9 186.7 C 274.3 189.1, 281.5 196.2, 283.7 199.2 C 287 203.7, 290.7 209.5, 291.1 210.9 C 291.3 211.3, 292.1 213.1, 293 215 C 294.4 217.7, 294.9 218.5, 296 219.2 C 297.6 220.2, 298 220.3, 303.7 220.6 C 307.7 220.9, 313.4 221.9, 315.2 222.7 C 315.5 222.8, 316.9 223.3, 318.2 223.8 C 319.6 224.3, 321 225, 321.4 225.3 C 321.8 225.6, 322.5 226, 322.8 226.1 C 324.1 226.6, 328.8 230, 330.9 231.9 C 333.7 234.6, 336 237.7, 337.8 241.4 C 340 245.9, 340.4 248, 340.5 253.3 C 340.5 258.9, 339.8 262, 337.7 265.7 C 337.5 265.9, 337.1 266.7, 336.8 267.4 C 335 270.8, 330.7 275.3, 325.5 279.2 L 324.2 280.2 304.5 280.3 C 284.9 280.5, 284.8 280.5, 283.4 281.2 C 279.3 283.5, 278.5 289, 281.8 292.5 C 282.7 293.4, 283.7 294.1, 284.6 294.3 C 285.6 294.6, 292.1 294.7, 306.6 294.6 L 327.2 294.5 329.7 293.2 C 331 292.5, 332.8 291.4, 333.6 290.9 C 334.4 290.3, 335.8 289.4, 336.6 288.8 C 338.7 287.3, 343.9 282.2, 345.7 279.8 C 350.3 273.8, 353 267.7, 354.2 260.8 C 355 256.2, 354.7 246.8, 353.6 243 C 350.1 231.1, 343.4 222.3, 332.4 215.2 C 325.6 210.7, 318.1 208.1, 309 207 C 304.8 206.4, 304.8 206.4, 304.2 205.3 C 303.3 203.4, 301 199.2, 300.2 197.9 C 298.5 194.8, 292.4 187.1, 289.2 183.7 C 279.8 174, 269.3 167.7, 256.3 164.2 C 249.2 162.3, 243.3 161.8, 234.8 162.4 M 225.3 243.5 C 223.4 244.5, 223.4 244.7, 223.3 262 C 223.3 272.9, 223.2 277.9, 223 278.2 C 222.7 278.6, 221.4 278.7, 218 278.7 C 213 278.7, 212.3 278.9, 211.1 280.6 C 209.7 282.7, 210.3 284.6, 213.4 288.2 C 215.7 290.9, 224.2 301.4, 225.4 303 C 225.9 303.7, 227.5 305.8, 229.1 307.6 C 230.6 309.4, 232.2 311.4, 232.7 312.1 C 234.3 314.1, 237 314.9, 239.4 313.9 C 240.1 313.6, 241.5 312.2, 243.3 309.8 C 244.9 307.8, 246.6 305.7, 247.2 305 C 247.8 304.4, 250.1 301.5, 252.4 298.7 C 259.2 290.2, 260.8 288.2, 261.4 287.5 C 262.8 286, 264 283.8, 264 282.9 C 264 282.4, 263.7 281.4, 263.3 280.8 C 262.2 278.9, 261.3 278.7, 256.3 278.7 C 253.2 278.7, 251.7 278.5, 251.4 278.3 C 251.1 278, 251 273.9, 251 262.1 C 251 244.4, 251 244.4, 248.9 243.5 C 247.2 242.8, 226.6 242.8, 225.3 243.5 M 98 363.4 C 92.4 366.1, 92.7 374.1, 98.5 376.3 C 100.3 377, 100.9 377, 115.2 376.9 L 130.2 376.8 131.6 376 C 135.7 373.8, 136.6 368.2, 133.4 364.9 C 131.4 362.8, 132 362.8, 115 362.8 C 99.5 362.7, 99.5 362.7, 98 363.4"/></svg>',
  language: '<svg viewBox="-10.28 -10.15 534.6 498.35" width="21.6" height="20.1" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 176.9 1 C 168.7 3.4, 162.7 9.1, 159.6 17.8 C 158.4 20.9, 158 26.1, 158 36.9 L 158 48 89.6 48.1 C 25.4 48.2, 21.1 48.3, 18.5 49.2 C 14 50.6, 10.9 52.5, 7.6 55.7 C 2.4 60.7, 0 66.4, 0 73.8 C 0 82.7, 3.8 89.4, 11.8 94.8 C 18.1 99.1, 5.6 98.7, 135.6 98.9 C 226.7 99, 251 99.1, 251 99.6 C 251 100, 250.4 101.9, 249.6 104 C 248.8 106.1, 247.2 110.1, 246.1 113 C 241.9 124, 241.4 125.4, 238.9 131.3 C 236.2 137.8, 233.8 143.2, 231.9 147.5 C 231.2 149, 230.2 151.3, 229.6 152.5 C 227.6 157, 218.5 175.3, 216.4 179.3 C 211.1 188.9, 209.6 191.5, 207.4 195.2 C 206.1 197.3, 205 199.1, 205 199.2 C 205 199.5, 201.1 205.8, 198.2 210.4 C 189.5 223.7, 189.9 223.2, 189.2 222.4 C 186.4 219.5, 168.1 193.1, 162 183.3 C 152 167.1, 148.9 161.5, 142.1 148.1 C 136.4 136.8, 131.3 131.9, 123.1 129.9 C 118.2 128.7, 115.1 128.8, 110.7 130 C 102.2 132.3, 96.1 138.1, 93.2 146.3 C 91.8 150.4, 91.6 156.4, 92.7 160.9 C 94.1 166.2, 101.4 180.2, 113.4 200.5 C 118.3 209, 125.7 220.4, 132.5 230.4 C 136.6 236.5, 153.2 258.9, 156.4 262.7 L 157.5 264.1 154.4 267.4 C 152.7 269.3, 149.1 273.1, 146.3 276 C 138.4 284.4, 124.2 298.6, 117.8 304.7 C 99.8 321.5, 74.8 341.3, 59.5 350.8 C 45.2 359.7, 44 360.5, 40.8 365 C 36.7 370.5, 35.4 381.1, 38 387.8 C 40.8 395.1, 46.5 400.5, 54 403 C 56.7 403.9, 58.1 404.1, 62.8 403.9 C 68.9 403.7, 71 403, 78.8 398.2 C 83 395.7, 98.4 385.3, 103 382 C 104.5 380.9, 106.9 379.2, 108.3 378.1 C 113.4 374.5, 126.3 364.2, 132 359.3 C 140 352.5, 139.9 352.6, 143.5 349.5 C 145.3 348, 147.1 346.4, 147.5 346 C 147.9 345.6, 151.1 342.7, 154.5 339.5 C 163.1 331.6, 178.3 316.3, 187.8 306 L 190.4 303.2 201.1 313.7 C 213.6 326.1, 219.1 331.2, 228.6 339 C 238.4 347.2, 242.3 349, 250.5 349 C 259.4 349, 267.6 344.1, 271.9 336.3 C 274.5 331.4, 275 329.6, 275 324.4 C 275 318.9, 274.7 317.4, 272.4 312.6 C 270.3 308.4, 268.4 306.3, 261.6 300.8 C 258.4 298.2, 253.3 293.8, 250.3 290.9 C 247.3 288.1, 244.7 285.7, 244.5 285.6 C 244.3 285.5, 239.3 280.5, 233.5 274.5 C 223.1 263.7, 222.9 263.4, 223.8 262.5 C 226.3 259.7, 241.3 237.2, 245.1 230.5 C 245.7 229.5, 246.5 228.2, 247.1 227.4 C 247.6 226.7, 248 226, 248 225.8 C 248 225.7, 249.1 223.7, 250.5 221.5 C 251.9 219.2, 254.1 215.4, 255.4 213 C 256.6 210.7, 259.3 205.7, 261.4 202 C 263.4 198.3, 266.5 192.3, 268.2 188.8 C 273 178.9, 278 168.4, 278 168.2 C 278 168.1, 278.5 166.8, 279.2 165.4 C 279.8 163.9, 281.1 161.1, 282 159 C 282.9 156.9, 284 154.4, 284.5 153.3 C 285.7 150.5, 294.4 128.9, 295.5 125.8 C 296 124.4, 297.1 121.3, 298 119 C 299.6 114.8, 300.5 112, 303.2 103.4 L 304.6 99 323.4 99 C 343.7 99, 347.5 98.7, 351.6 96.8 C 365.8 90.3, 371 75.2, 363.8 61.2 C 362.3 58.3, 357.1 53, 354.2 51.6 C 346.8 47.9, 348.9 48, 275.4 48 L 209 48 209 36.9 C 209 22.7, 208.6 19.9, 205.6 13.6 C 204.2 10.4, 199.2 5.2, 195.7 3.3 C 190 0.1, 183.1 -0.7, 176.9 1 M 380.5 177.5 C 379.8 177.7, 378.2 178.2, 377 178.5 C 374 179.4, 369.7 182.4, 366.9 185.4 C 364.1 188.5, 362 192.8, 357.5 204 C 356.4 206.9, 355 210.2, 354.5 211.3 C 354 212.4, 352.4 216.3, 350.9 220 C 349.3 223.7, 346.7 230.1, 345 234.3 C 343.3 238.4, 340.7 244.8, 339.1 248.5 C 337.6 252.2, 336 256.2, 335.5 257.3 C 335 258.4, 333.4 262.3, 331.9 266 C 330.3 269.7, 327.7 276.1, 326.1 280.1 C 324.4 284.2, 321.6 290.8, 319.9 294.9 C 318.3 298.9, 315.7 305.3, 314.1 309 C 312.6 312.7, 311 316.7, 310.5 317.8 C 310 318.9, 308.4 322.8, 306.9 326.5 C 305.3 330.2, 302.7 336.6, 301 340.8 C 299.3 344.9, 296.7 351.3, 295.1 355 C 293.6 358.7, 292 362.7, 291.5 363.8 C 291 364.9, 289.6 368.1, 288.5 371 C 287.4 373.9, 286 377.2, 285.5 378.3 C 285 379.4, 283.4 383.3, 281.9 387 C 280.3 390.7, 277.7 397.1, 276 401.3 C 274.3 405.4, 271.7 411.8, 270.1 415.5 C 268.6 419.2, 267 423.2, 266.5 424.3 C 266 425.4, 264.7 428.6, 263.5 431.5 C 262.4 434.4, 260.8 438.2, 260 440.1 C 258.3 443.9, 257 449.5, 257 452.9 C 257 456, 258.7 462.7, 260 464.5 C 260.5 465.3, 261 466.1, 261 466.4 C 261 466.7, 262.5 468.4, 264.3 470.2 C 273.8 479.6, 287.3 480.5, 297.6 472.4 C 302.5 468.5, 304.3 465.7, 309.2 453.3 C 311.1 448.6, 312.9 444, 313.4 443 C 315.1 439.1, 315.5 438.1, 317 434.3 C 317.9 432.1, 318.9 429.5, 319.3 428.5 C 319.8 427.5, 320.3 426.3, 320.5 425.8 C 320.7 425.2, 321.2 424, 321.7 423 C 322.1 422, 322.9 420, 323.5 418.5 C 324.1 417, 324.9 415.1, 325.2 414.3 C 325.6 413.4, 326 412.4, 326.2 411.9 C 326.5 411, 329.7 411, 385.5 411 C 441.3 411, 444.5 411, 444.8 411.9 C 445 412.4, 445.4 413.4, 445.8 414.3 C 446.1 415.1, 446.9 417, 447.5 418.5 C 448.1 420, 448.9 422, 449.3 423 C 449.8 424, 450.3 425.2, 450.5 425.8 C 450.7 426.3, 451.2 427.5, 451.7 428.5 C 452.1 429.5, 453.1 432.1, 454 434.3 C 455.5 438.1, 455.9 439.1, 457.6 443 C 458.1 444, 459.9 448.6, 461.8 453.3 C 466 463.7, 467.8 466.9, 471.6 470.6 C 479.8 478.6, 492.7 479.9, 502.5 473.7 C 505.4 471.9, 509.9 467, 511.2 464.3 C 515.1 456.4, 515 448.5, 510.8 439.3 C 510.1 437.9, 508.4 433.7, 506.8 430 C 505.3 426.3, 502.5 419.4, 500.6 414.6 C 498.6 409.9, 495.4 402.1, 493.4 397.4 C 491.5 392.6, 488.7 385.7, 487.2 382 C 485.6 378.3, 484 374.4, 483.5 373.3 C 483 372.2, 481.4 368.3, 480 364.8 C 478.6 361.2, 477 357.4, 476.5 356.3 C 476 355.2, 474.4 351.2, 472.9 347.5 C 471.3 343.8, 468.5 336.8, 466.5 332 C 464.5 327.2, 461.7 320.2, 460.2 316.5 C 458.6 312.8, 457 308.9, 456.5 307.8 C 456 306.7, 454.4 302.8, 453 299.3 C 451.6 295.7, 450 291.9, 449.5 290.8 C 449 289.7, 447.4 285.7, 445.9 282 C 443.3 275.7, 440.9 269.8, 432.4 249.3 C 430.5 244.6, 427.7 237.7, 426.2 234 C 424.6 230.3, 423 226.4, 422.5 225.3 C 422 224.2, 420.4 220.3, 419 216.8 C 417.6 213.2, 416 209.4, 415.5 208.3 C 415 207.2, 413.4 203.1, 411.8 199.4 C 408.6 191.2, 407.1 188.6, 404 185.3 C 401.8 182.9, 397.3 179.6, 395.3 178.8 C 391.2 177.2, 383.5 176.5, 380.5 177.5 M 385 269.3 C 385 269.7, 384.5 271.1, 384 272.4 C 383.4 273.7, 382.7 275.3, 382.5 275.9 C 382.2 276.5, 381.8 277.5, 381.6 278.1 C 381.3 278.7, 380.8 280, 380.3 281 C 379.9 282, 379.1 284, 378.5 285.5 C 377.9 287, 377.1 289, 376.7 290 C 376.2 291, 375.7 292.2, 375.5 292.8 C 375.3 293.3, 374.8 294.5, 374.3 295.5 C 373.9 296.5, 372.9 299.1, 372 301.3 C 371.1 303.5, 370.1 306, 369.7 307 C 369.2 308, 368.7 309.2, 368.5 309.8 C 368.3 310.3, 367.8 311.5, 367.3 312.5 C 366.9 313.5, 365.9 316.1, 365 318.3 C 364.1 320.5, 363.1 323, 362.7 323.9 C 362.3 324.8, 361.7 326.2, 361.3 327.1 C 360.9 328, 359.6 331.1, 358.5 334 C 356.5 339, 356.1 340.1, 354.4 344 C 353.9 345, 352.5 348.5, 351.2 351.8 C 349.9 355.1, 348.5 358.3, 348.2 359 C 347.8 359.6, 347.7 360.4, 347.8 360.6 C 348.2 361.2, 423.5 361.1, 423.5 360.5 C 423.5 360.1, 423.2 359.1, 422.8 358.2 C 420.9 354.1, 420.5 353.1, 419.5 350.5 C 418.9 349, 418.1 347, 417.7 346.1 C 417.3 345.2, 416.7 343.8, 416.3 342.9 C 415.9 342, 414.9 339.5, 414 337.3 C 413.1 335.1, 412.1 332.5, 411.7 331.6 C 411.3 330.7, 410.7 329.3, 410.3 328.4 C 409.9 327.5, 408.9 325, 408 322.8 C 407.1 320.6, 406.1 318, 405.7 317 C 404 313.2, 403.5 312.1, 402.5 309.5 C 401.9 308, 401.1 306, 400.7 305 C 400.2 304, 399.7 302.8, 399.5 302.3 C 399.3 301.7, 398.8 300.5, 398.3 299.5 C 397.9 298.5, 397.1 296.5, 396.5 295 C 395.9 293.5, 395.1 291.5, 394.7 290.6 C 394.3 289.7, 393.7 288.3, 393.3 287.4 C 392.9 286.5, 391.9 284, 391 281.8 C 389.4 277.6, 388.9 276.4, 387.1 272.4 C 386.5 271.1, 386 269.7, 386 269.3 C 386 268.8, 385.8 268.5, 385.5 268.5 C 385.2 268.5, 385 268.8, 385 269.3"/></svg>',
  gift: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="9" width="17" height="11" rx="1.5"/><path d="M2.5 6.5h19V9h-19zM12 6.5V20M12 6.5C10 3 7 3.5 7.5 5.5c.3 1 2.5 1 4.5 1Zm0 0c2-3.5 5-3 4.5-1-.3 1-2.5 1-4.5 1Z"/></svg>',
  task: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5A3.5 3.5 0 0 1 16.5 11M12 14v4M8.5 20.5h7M9.5 18h5"/></svg>',
  power: '<svg viewBox="-7.86 -7.84 340.8 408.62" width="19.1" height="22.9" aria-hidden="true" preserveAspectRatio="xMidYMid meet"><path fill="currentColor" fill-rule="evenodd" d="M 5.9 0.5 C 3.8 1.2, 1.3 3.7, 0.5 5.9 C 0 7.3, 0 20.4, 0 161 C 0 296.4, 0.1 314.7, 0.5 316.2 C 1.4 319.1, 2.8 320.2, 12.8 325.3 C 16.5 327.2, 19.7 328.9, 19.8 329 C 20 329.1, 22.9 330.6, 26.2 332.3 C 29.5 334, 34.9 336.9, 38.3 338.7 C 44.1 341.7, 54 346.9, 62.5 351.3 C 64.5 352.4, 68.3 354.3, 70.8 355.7 C 73.4 357, 76.4 358.6, 77.5 359.2 C 78.6 359.8, 83.8 362.5, 89 365.2 C 102.6 372.2, 112.2 377.2, 116.8 379.7 C 143.2 393.5, 142.5 393.2, 145.2 392.8 C 147.2 392.5, 149.9 390.8, 151.1 389.2 C 153 386.3, 153 386.7, 153 353.1 L 153 322.4 186.1 322.3 C 211 322.2, 219.5 322, 220.3 321.7 C 222.3 321.1, 224.7 319, 225.6 317.2 L 226.5 315.5 226.5 255.2 C 226.5 222, 226.4 194.4, 226.3 194 C 225.9 192.6, 223.8 190.1, 222.2 189.1 C 220.4 188.1, 217.5 187.7, 215.4 188.3 C 213.8 188.7, 211.9 190.3, 210.5 192.4 L 209.5 193.8 209.3 249.1 C 209.2 279.6, 209.1 304.5, 209.1 304.6 C 209 304.6, 196.4 304.7, 181 304.7 L 153 304.7 153 192.1 C 153 70, 153.1 77.7, 151.2 74.8 C 149.9 72.8, 149.7 72.7, 137 66.1 C 134.9 65, 131.7 63.3, 130 62.4 C 128.3 61.5, 124.6 59.6, 121.8 58.2 C 119.1 56.7, 115.5 54.9, 113.8 54 C 112.2 53.1, 107.2 50.5, 102.8 48.3 C 98.4 46, 91.8 42.5, 88 40.5 C 84.2 38.5, 79.1 35.9, 76.7 34.6 C 74.2 33.3, 71.3 31.8, 70.2 31.2 C 69.1 30.6, 65.8 28.8, 62.8 27.3 C 59.9 25.8, 55.9 23.7, 54 22.7 C 52.1 21.6, 49.6 20.3, 48.4 19.7 C 46.4 18.7, 45.8 17.9, 46.9 17.5 C 47.8 17.2, 208.1 17.3, 208.7 17.7 C 209.1 17.9, 209.2 24.4, 209.3 71.4 L 209.5 124.8 210.3 126.5 C 213.3 132.3, 220.2 133, 224.5 128 C 226.8 125.2, 226.7 129.4, 226.7 65.7 C 226.7 14.9, 226.6 7.9, 226.2 6.4 C 225.5 4.3, 222.8 1.3, 220.8 0.6 C 218.8 -0.1, 8.2 -0.2, 5.9 0.5 M 265.5 85.3 C 263.3 86.2, 261.5 88.1, 260.7 90.2 C 259.3 93.8, 260 96, 263.9 101.5 C 265.1 103.3, 266.9 105.8, 267.8 107.2 C 269.7 109.9, 277.3 120.7, 278.8 122.8 C 279.4 123.6, 281 125.9, 282.4 127.9 C 286.2 133.4, 294.2 144.9, 298.4 150.8 C 298.6 151.1, 298.8 151.5, 298.8 151.8 C 298.8 152.1, 284.6 152.2, 235 152.3 L 171.2 152.5 169.8 153.2 C 163.4 156.7, 163.3 165.6, 169.7 168.8 L 171.5 169.7 234.8 169.7 C 274.7 169.7, 298.4 169.8, 298.7 170 C 299.1 170.3, 299.1 170.4, 298.7 171.1 C 298 172.2, 295.3 176.1, 291.8 181 C 288.9 185.2, 285.3 190.2, 281.2 196.2 C 279.7 198.3, 276.6 202.8, 274.2 206.2 C 271.8 209.6, 268.7 214, 267.3 215.9 C 266 217.9, 264.2 220.4, 263.5 221.4 C 261.4 224.1, 260 227, 260 228.8 C 260 232.6, 262.6 236.1, 266 237.1 C 268.6 237.9, 270 237.8, 272.3 236.7 C 274.5 235.5, 275.4 234.6, 278.6 230 C 282.1 225, 295.2 206.3, 297.9 202.6 C 299.2 200.7, 300.6 198.8, 300.9 198.3 C 301.5 197.5, 308.1 188.1, 314.2 179.5 C 315.9 177.1, 318.3 173.6, 319.7 171.7 C 321 169.7, 322.5 167.7, 322.9 167.2 C 325.1 164.5, 325.7 160.6, 324.4 157.6 C 324 156.7, 323 155.1, 322.1 153.9 C 321.2 152.8, 319.5 150.4, 318.3 148.7 C 317.1 146.9, 315.1 144.1, 313.8 142.3 C 312.5 140.5, 310.9 138.2, 310.2 137.1 C 308.7 135, 307.9 133.9, 303.5 127.7 C 301.9 125.4, 299.4 121.9, 298.1 120 C 296.8 118.1, 294.8 115.2, 293.6 113.7 C 292.5 112.1, 290.7 109.6, 289.6 108 C 288.6 106.4, 286.3 103.2, 284.6 100.8 C 282.9 98.4, 280.8 95.3, 279.8 94 C 277.1 90.1, 275.1 87.6, 274.1 86.6 C 272 84.7, 268.5 84.2, 265.5 85.3"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>',
};
function ckMenuRow(icon, label, action, badge){
  return `<button class="ck-row" type="button" onclick="${action}"><span class="ck-row-ic">${CK_MENU_ICONS[icon]}</span><span class="ck-row-t">${esc(label)}</span>${badge ? `<em class="ck-row-badge">${badge}</em>` : ''}<span class="ck-row-go">${CK_MENU_ICONS.chev}</span></button>`;
}
async function renderAccount(){
  // The loading box shows while the member's own figures are read from the database; the page then appears once.
  $('pageHost').innerHTML = '<div class="ck-sub ck-my ck-shell"></div>';
  const r = await api('/account');
  if (r.status === 'success' && r.account) STATE.account = r.account;
  if (STATE.page !== 'account') return;
  paintAccount();
}
function paintAccount(){
  const a = STATE.account || {};
  const avatar = STATE.profileLogo
    ? `<img src="${esc(STATE.profileLogo)}" alt="" onerror="this.style.display='none'">`
    : `<span class="v-av-fb">${VI.person}</span>`;
  const html = `
<div class="ck-sub ck-my v-my">
  <div class="ck-me${STATE.myHero ? ' has-img' : ''}"${STATE.myHero ? ` style="--ck-me-img:url('${esc(STATE.myHero)}')"` : ''}>
    <div class="ck-me-top">
      <div class="ck-avatar">${avatar}<i class="ck-vip">VIP${Number(a.vipLevel) || 0}</i></div>
      <div class="ck-me-id"><div class="ck-me-phone">${esc(localDigits(a.phone) ? dial() + localDigits(a.phone) : (a.phone || ''))}</div>${a.publicId ? `<span class="ck-idchip">ID ${esc(a.publicId)}</span>` : ''}</div>
    </div>
  </div>
  <div class="ck-balcard">
    <div><b id="myBalance" data-plain="1">${esc(ckTile(a.walletBalance))}</b><span>Balance</span></div>
    <div onclick="openDepositSheet()"><b data-plain="1" id="myDeposited">${esc(ckTile(a.totalDeposited))}</b><span>Deposit</span></div>
    <div><b data-plain="1" id="myEarned">${esc(ckTile(a.totalEarned))}</b><span>Total income</span></div>
  </div>
  <div class="ck-menu">
    ${ckMenuRow('mail', 'Messages', 'openMessagesSheet()')}
    ${ckMenuRow('person', 'Personal information', 'openPersonalInfo()')}
    ${ckMenuRow('income', 'Income details', "openBalanceDetails('income')")}
    ${ckMenuRow('deposit', 'Deposit details', "openBalanceDetails('deposit')")}
    ${ckMenuRow('withdraw', 'Withdrawal details', "openBalanceDetails('withdraw')")}
    ${ckMenuRow('about', 'About us', 'openRulesPage()')}
    ${ckMenuRow('download', 'Download', 'promptInstallApp()')}
    ${ckMenuRow('language', 'Language', 'openLangPicker()')}
    ${ckMenuRow('power', 'Sign out', 'doLogout()')}
  </div>
</div>`;
  $('pageHost').innerHTML = html;
}
// Language: a white sheet from the bottom with one line per language this app offers (English only).
window.openLangPicker = function(){
  closeCkLang();
  const wrap = document.createElement('div'); wrap.id = 'ckLangPop'; wrap.className = 'ck-langpop';
  wrap.onclick = e => { if (e.target === wrap) closeCkLang(); };
  wrap.innerHTML = `<div class="ck-langcard">${LANG_ALLOWED.map(c => `<button type="button" class="${c === LANG ? 'on' : ''}" onclick="pickLang('${c}')">${esc(langMeta(c).native)}</button>`).join('')}</div>`;
  document.body.appendChild(wrap);
};
function closeCkLang(){ const w = $('ckLangPop'); if (w) w.remove(); }
window.pickLang = function(c){ try { setLang(c, {}); } catch (_) {} closeCkLang(); };
// Personal information: the wallet, the login password and the trade password, in one place.
var CK_PW_ART = `<svg viewBox="0 0 1080 735" aria-hidden="true"><path fill="#000" fill-rule="evenodd" d="M348.5 599.1C348.1 599.0 346.9 598.3 345.8 597.5C344.6 596.8 343.0 595.8 342.0 595.3C341.0 594.8 339.6 594.0 338.8 593.5C337.9 593.0 336.4 592.1 335.2 591.5C334.1 590.9 332.6 590.0 331.8 589.5C330.9 589.0 329.4 588.1 328.2 587.6C327.1 587.0 325.5 586.1 324.5 585.4C323.5 584.8 321.5 583.6 319.9 582.8C318.3 582.1 316.9 581.2 316.7 581.0C316.6 580.7 315.0 579.8 313.2 579.0C311.5 578.2 309.9 577.3 309.8 577.0C309.6 576.8 308.2 575.9 306.6 575.2C305.0 574.4 303.2 573.4 302.6 572.9C301.3 572.0 298.8 571.7 298.3 572.4C297.8 573.2 292.0 575.8 289.0 576.7C283.8 578.2 276.5 577.7 272.9 575.5C272.0 575.0 270.8 574.3 270.2 574.1C269.7 573.8 268.9 573.2 268.5 572.8C268.2 572.4 267.6 572.0 267.3 572.0C266.9 572.0 266.2 571.5 265.8 571.0C265.3 570.5 264.6 570.0 264.2 570.0C263.9 570.0 263.2 569.5 262.8 569.0C262.3 568.5 261.6 568.0 261.4 568.0C261.2 568.0 259.3 566.9 257.2 565.5C255.1 564.1 253.3 563.0 253.0 563.0C252.8 563.0 252.2 562.5 251.8 562.0C251.3 561.5 250.6 561.0 250.2 561.0C249.9 561.0 249.2 560.5 248.8 560.0C248.3 559.5 247.6 559.0 247.3 559.0C246.9 559.0 246.2 558.5 245.8 558.0C245.3 557.5 244.6 557.0 244.2 557.0C243.9 557.0 243.2 556.5 242.8 556.0C242.3 555.5 241.6 555.0 241.4 555.0C241.1 555.0 239.9 554.3 238.8 553.5C237.6 552.7 236.4 552.0 236.1 552.0C235.9 552.0 235.2 551.5 234.8 551.0C234.3 550.5 233.6 550.0 233.2 550.0C232.4 550.0 228.4 545.2 227.4 543.0C225.5 538.8 225.5 539.2 225.2 411.4C224.8 284.1 224.9 283.1 226.6 274.0C227.9 266.9 234.1 251.3 236.2 249.5C236.7 249.2 237.0 248.6 237.0 248.3C237.0 247.9 237.4 247.2 238.0 246.8C238.6 246.3 239.0 245.7 239.0 245.4C239.0 242.9 254.9 227.3 260.8 224.0C261.9 223.4 262.9 222.7 263.0 222.6C263.1 222.4 263.8 221.9 264.4 221.6C265.1 221.2 266.4 220.5 267.3 220.0C268.2 219.4 269.8 218.5 270.9 217.9C271.9 217.4 273.0 216.7 273.2 216.5C273.5 216.3 274.6 215.6 275.6 215.1C276.7 214.5 278.3 213.5 279.2 213.0C280.2 212.4 281.8 211.5 282.9 210.9C283.9 210.4 285.0 209.7 285.2 209.5C285.5 209.3 286.6 208.6 287.6 208.1C288.7 207.5 290.3 206.5 291.2 206.0C292.2 205.4 293.8 204.5 294.9 203.9C295.9 203.4 297.0 202.7 297.2 202.5C297.5 202.3 298.6 201.6 299.6 201.1C300.7 200.5 302.3 199.5 303.2 199.0C304.2 198.4 305.8 197.5 306.9 196.9C307.9 196.4 309.0 195.7 309.2 195.5C309.5 195.3 310.6 194.6 311.6 194.1C312.7 193.5 314.3 192.5 315.2 192.0C316.2 191.4 317.8 190.5 318.9 189.9C319.9 189.4 321.0 188.7 321.2 188.5C321.5 188.3 322.6 187.6 323.6 187.1C324.7 186.5 326.3 185.5 327.2 185.0C328.2 184.4 329.8 183.5 330.9 182.9C331.9 182.4 333.0 181.7 333.2 181.5C333.5 181.3 334.6 180.6 335.6 180.1C336.7 179.5 338.3 178.5 339.2 178.0C340.2 177.4 341.8 176.5 342.9 175.9C343.9 175.4 345.0 174.7 345.2 174.5C345.5 174.3 346.6 173.6 347.6 173.1C348.7 172.5 350.3 171.5 351.2 171.0C352.2 170.4 353.8 169.5 354.9 168.9C355.9 168.4 357.0 167.7 357.2 167.5C357.5 167.3 358.6 166.6 359.6 166.1C360.7 165.5 362.3 164.5 363.2 164.0C364.2 163.4 365.8 162.5 366.9 161.9C367.9 161.4 369.3 160.5 370.1 159.9C370.8 159.4 371.6 159.0 371.7 159.0C371.9 159.0 373.0 158.4 374.2 157.6C375.3 156.8 376.9 155.9 377.8 155.5C378.6 155.1 379.8 154.4 380.5 154.0C381.2 153.5 382.6 152.6 383.6 152.1C384.7 151.5 386.3 150.5 387.2 150.0C388.2 149.4 389.8 148.5 390.9 147.9C391.9 147.4 393.0 146.7 393.2 146.5C393.5 146.3 394.6 145.6 395.6 145.1C396.7 144.5 398.3 143.5 399.2 143.0C400.2 142.4 401.8 141.5 402.9 140.9C403.9 140.4 405.0 139.7 405.2 139.5C405.5 139.3 406.6 138.6 407.6 138.1C408.7 137.5 410.3 136.5 411.2 136.0C412.2 135.4 413.8 134.5 414.9 133.9C415.9 133.4 417.0 132.7 417.2 132.5C417.5 132.3 418.6 131.7 419.6 131.1C423.2 129.1 423.8 128.7 424.0 128.5C424.1 128.4 424.9 127.9 425.8 127.5C426.6 127.1 427.8 126.4 428.5 126.0C429.2 125.5 430.6 124.6 431.6 124.1C432.7 123.5 434.3 122.5 435.3 122.0C436.2 121.4 437.8 120.5 438.9 119.9C439.9 119.4 441.0 118.7 441.2 118.5C441.5 118.3 442.6 117.7 443.6 117.1C447.2 115.1 447.8 114.7 448.0 114.5C448.1 114.4 448.9 113.9 449.8 113.5C450.6 113.1 451.8 112.4 452.5 112.0C453.2 111.5 454.6 110.6 455.6 110.1C456.7 109.5 458.3 108.5 459.2 108.0C460.2 107.4 461.8 106.5 462.9 105.9C463.9 105.4 465.0 104.7 465.2 104.5C465.5 104.3 466.6 103.6 467.6 103.1C468.7 102.5 470.3 101.5 471.2 101.0C472.2 100.4 473.8 99.5 474.9 98.9C475.9 98.4 477.0 97.7 477.2 97.5C477.5 97.3 478.6 96.6 479.6 96.1C480.7 95.5 482.3 94.5 483.2 94.0C484.2 93.4 485.8 92.5 486.9 91.9C487.9 91.4 489.0 90.7 489.2 90.5C489.5 90.3 490.6 89.6 491.6 89.1C492.7 88.5 494.3 87.5 495.2 87.0C496.2 86.4 497.8 85.5 498.9 84.9C499.9 84.4 501.0 83.7 501.2 83.5C501.5 83.3 502.6 82.6 503.6 82.1C504.7 81.5 506.3 80.5 507.2 80.0C508.2 79.4 509.8 78.5 510.9 77.9C511.9 77.4 513.0 76.7 513.2 76.5C513.5 76.3 514.6 75.6 515.6 75.1C516.7 74.5 518.3 73.5 519.2 73.0C520.2 72.4 521.8 71.5 522.9 70.9C523.9 70.4 525.0 69.7 525.2 69.5C525.5 69.3 526.6 68.6 527.6 68.1C528.7 67.5 530.3 66.5 531.2 66.0C532.2 65.4 533.8 64.5 534.9 63.9C535.9 63.4 537.0 62.7 537.2 62.5C537.5 62.3 538.6 61.6 539.6 61.1C540.7 60.5 542.3 59.5 543.2 59.0C544.2 58.4 545.8 57.5 546.9 56.9C547.9 56.4 549.0 55.7 549.2 55.5C549.5 55.3 550.6 54.6 551.6 54.1C552.7 53.5 554.3 52.5 555.2 52.0C556.2 51.4 557.8 50.5 558.9 49.9C559.9 49.4 561.3 48.5 562.1 47.9C562.8 47.4 563.6 47.0 563.7 47.0C563.9 47.0 565.0 46.4 566.2 45.6C567.3 44.8 568.9 43.9 569.8 43.5C570.6 43.1 571.8 42.4 572.5 42.0C573.2 41.5 574.6 40.6 575.6 40.1C576.7 39.5 578.3 38.5 579.4 37.9C593.0 30.1 597.9 30.0 611.3 37.2C612.5 37.8 613.8 38.6 614.2 39.0C614.6 39.3 616.3 40.3 617.9 41.1C619.5 41.9 621.1 42.9 621.5 43.2C621.9 43.6 623.1 44.2 624.1 44.7C625.1 45.1 626.1 45.7 626.3 46.0C626.4 46.3 627.5 46.9 628.7 47.5C629.8 48.0 631.5 48.9 632.5 49.6C633.5 50.2 634.9 51.1 635.8 51.5C636.6 51.9 637.6 52.5 638.1 52.9C638.5 53.3 640.2 54.2 641.7 55.0C647.6 58.1 651.5 61.7 653.3 66.0C654.3 68.3 654.9 69.7 655.6 71.5C656.1 72.9 656.3 89.4 656.4 161.2C656.5 248.5 656.5 249.2 657.5 250.3C658.1 250.9 660.0 252.1 661.8 253.0C663.5 253.9 665.1 254.8 665.3 255.0C665.4 255.3 666.4 255.9 667.4 256.3C668.4 256.8 670.1 257.8 671.2 258.5C672.4 259.2 673.9 260.1 674.8 260.5C675.6 260.9 677.1 261.8 678.2 262.5C679.4 263.2 681.1 264.2 682.1 264.7C683.1 265.1 684.1 265.7 684.3 266.0C684.4 266.3 685.5 267.0 686.7 267.5C687.8 268.1 689.4 269.0 690.2 269.5C691.1 270.0 692.5 270.9 693.5 271.3C694.5 271.8 696.0 272.7 697.0 273.4C698.0 274.1 699.7 275.0 700.8 275.5C702.0 276.1 703.1 276.7 703.2 277.0C703.4 277.3 704.5 277.9 705.7 278.5C706.8 279.0 708.5 279.9 709.5 280.6C710.5 281.3 712.1 282.2 713.1 282.7C714.1 283.1 715.1 283.7 715.3 284.0C715.4 284.3 716.5 284.9 717.7 285.5C718.8 286.0 720.5 286.9 721.5 287.6C722.5 288.3 724.0 289.2 725.0 289.7C726.0 290.1 727.4 291.0 728.2 291.5C729.1 292.0 730.7 292.9 731.8 293.5C733.0 294.0 734.1 294.7 734.3 295.0C734.4 295.3 735.5 295.9 736.7 296.5C737.8 297.0 739.5 297.9 740.5 298.6C741.5 299.3 743.0 300.2 744.0 300.7C745.0 301.1 746.4 302.0 747.2 302.5C748.1 303.0 749.7 303.9 750.8 304.5C752.0 305.0 753.1 305.7 753.3 306.0C753.4 306.3 754.5 306.9 755.7 307.5C756.8 308.0 758.5 308.9 759.5 309.6C760.5 310.3 762.0 311.2 763.0 311.7C764.0 312.1 765.4 313.0 766.2 313.5C767.1 314.0 768.7 314.9 769.8 315.5C771.0 316.0 772.1 316.7 772.2 317.0C772.4 317.3 773.4 317.9 774.4 318.3C775.4 318.8 777.1 319.8 778.2 320.5C779.4 321.2 780.9 322.1 781.8 322.5C782.6 322.9 784.1 323.8 785.2 324.5C786.4 325.2 788.1 326.2 789.1 326.7C790.1 327.1 791.1 327.7 791.2 328.0C791.4 328.3 792.4 328.9 793.4 329.3C794.4 329.8 796.1 330.8 797.2 331.5C798.4 332.2 799.9 333.1 800.8 333.5C801.6 333.9 803.1 334.8 804.2 335.5C805.4 336.2 807.1 337.2 808.1 337.7C809.1 338.1 810.1 338.7 810.2 339.0C810.4 339.3 812.0 340.2 813.8 341.0C815.5 341.8 817.1 342.7 817.3 343.0C817.4 343.3 818.4 343.9 819.4 344.3C820.4 344.8 822.0 345.7 823.0 346.4C824.0 347.1 825.7 348.0 826.8 348.5C828.0 349.1 829.1 349.7 829.2 350.0C829.4 350.3 830.3 350.8 831.2 351.3C838.4 354.7 848.7 367.5 851.5 376.5C851.8 377.7 852.5 379.8 852.9 381.0C853.3 382.2 853.8 385.5 854.0 388.2C854.7 395.8 854.1 540.7 853.4 543.5C851.7 550.6 848.3 554.4 837.6 561.6C833.2 564.6 829.4 567.0 829.3 567.0C829.1 567.0 826.0 569.0 822.4 571.4C813.9 577.1 810.6 577.5 802.5 573.9C800.1 572.8 798.2 573.1 795.4 575.1C794.7 575.6 792.9 576.6 791.4 577.4C789.9 578.2 787.9 579.3 786.9 579.9C785.8 580.5 784.2 581.5 783.2 582.0C782.3 582.5 780.7 583.5 779.6 584.1C778.6 584.7 776.6 585.8 775.1 586.6C773.6 587.4 771.8 588.4 771.1 588.9C769.1 590.4 767.9 590.4 766.4 589.0C765.2 587.8 761.0 581.8 761.0 581.3C761.0 581.1 759.9 579.3 758.5 577.2C757.1 575.2 756.0 573.4 756.0 573.2C756.0 573.1 754.9 571.3 753.5 569.2C752.1 567.2 751.0 565.4 751.0 565.3C751.0 565.1 749.9 563.3 748.5 561.3C747.1 559.2 746.0 557.4 746.0 557.2C746.0 557.1 744.9 555.3 743.5 553.2C742.1 551.2 741.0 549.4 741.0 549.2C741.0 549.1 739.9 547.3 738.5 545.2C737.1 543.2 736.0 541.4 736.0 541.2C736.0 541.1 735.1 539.6 734.0 538.0C732.9 536.4 732.0 534.9 732.0 534.6C732.0 533.8 729.1 531.4 726.2 529.9C724.6 529.1 722.9 528.1 722.5 527.8C722.1 527.4 721.0 526.8 720.0 526.3C719.0 525.8 717.6 525.0 716.8 524.5C715.9 524.0 714.5 523.1 713.5 522.7C712.5 522.2 711.0 521.3 710.0 520.6C709.0 519.9 707.3 519.0 706.2 518.5C705.0 517.9 703.9 517.3 703.8 517.0C703.6 516.7 702.6 516.1 701.6 515.7C700.6 515.2 698.9 514.2 697.8 513.5C696.6 512.8 695.1 511.9 694.2 511.5C693.4 511.1 691.9 510.2 690.8 509.5C689.6 508.8 687.9 507.8 686.9 507.3C685.9 506.9 684.9 506.3 684.7 506.0C684.6 505.7 683.5 505.1 682.3 504.5C681.2 504.0 679.5 503.1 678.5 502.4C677.5 501.7 676.0 500.8 675.0 500.3C674.0 499.9 672.6 499.0 671.8 498.5C670.9 498.0 669.5 497.1 668.5 496.7C667.5 496.2 666.0 495.3 665.0 494.6C664.0 493.9 662.3 493.0 661.2 492.5C660.0 491.9 658.9 491.3 658.8 491.0C658.6 490.8 657.0 489.8 655.3 489.0C653.5 488.2 651.9 487.3 651.7 487.0C651.6 486.7 650.6 486.1 649.6 485.7C648.6 485.2 647.0 484.3 646.0 483.6C645.0 482.9 643.3 482.0 642.2 481.5C641.0 480.9 639.9 480.3 639.7 480.0C639.6 479.7 638.5 479.1 637.3 478.5C636.2 478.0 634.5 477.1 633.5 476.4C632.5 475.7 631.0 474.8 630.0 474.3C629.0 473.9 627.6 473.0 626.8 472.5C625.9 472.0 624.5 471.1 623.5 470.7C622.5 470.2 621.0 469.3 620.0 468.6C619.0 467.9 617.3 467.0 616.2 466.5C615.0 465.9 613.9 465.3 613.8 465.0C613.6 464.7 612.6 464.1 611.6 463.7C610.6 463.2 608.9 462.2 607.8 461.5C606.6 460.8 605.1 459.9 604.2 459.5C603.4 459.1 601.8 458.1 600.6 457.4C599.5 456.6 598.4 456.0 598.3 456.0C595.8 456.0 580.0 438.9 580.0 436.3C580.0 436.1 579.5 434.9 579.0 433.6C576.6 428.2 575.8 425.6 574.5 418.9C573.7 414.8 573.8 414.8 568.4 417.9C567.3 418.5 565.7 419.4 564.8 420.0C563.8 420.6 562.2 421.4 561.2 422.0C560.3 422.5 558.7 423.4 557.8 424.0C556.8 424.6 555.2 425.4 554.2 426.0C553.3 426.6 551.7 427.4 550.8 428.0C549.8 428.6 548.2 429.5 547.1 430.1C546.1 430.6 544.7 431.5 544.0 432.0C543.3 432.4 542.1 433.1 541.2 433.5C540.4 433.9 538.9 434.8 537.8 435.5C536.6 436.2 535.1 437.1 534.2 437.5C533.4 437.9 531.9 438.8 530.8 439.5C529.6 440.2 528.1 441.1 527.2 441.5C526.4 441.9 524.9 442.8 523.8 443.5C522.6 444.2 521.1 445.1 520.2 445.5C519.4 445.9 517.9 446.8 516.8 447.5C515.6 448.2 514.1 449.1 513.2 449.5C512.4 449.9 511.2 450.6 510.5 451.0C509.8 451.5 508.4 452.4 507.4 452.9C506.3 453.5 504.7 454.4 503.8 455.0C502.8 455.6 501.2 456.4 500.2 457.0C499.3 457.6 497.7 458.4 496.8 459.0C495.8 459.6 494.2 460.4 493.2 461.0C492.3 461.6 490.7 462.4 489.8 463.0C487.8 464.1 485.3 465.5 483.4 466.6C482.8 466.9 482.1 467.4 482.0 467.5C481.9 467.6 480.9 468.2 479.8 468.8C477.2 470.1 475.3 471.2 475.0 471.5C474.9 471.6 473.9 472.2 472.8 472.8C470.2 474.1 468.3 475.2 468.0 475.5C467.9 475.6 467.1 476.1 466.2 476.5C465.4 476.9 463.9 477.8 462.8 478.5C461.6 479.2 460.1 480.1 459.2 480.5C458.4 480.9 456.9 481.8 455.8 482.5C454.6 483.2 453.1 484.1 452.2 484.5C451.4 484.9 449.9 485.8 448.8 486.5C447.6 487.2 446.1 488.1 445.2 488.5C444.4 488.9 442.9 489.8 441.8 490.5C440.6 491.2 439.1 492.1 438.2 492.5C437.4 492.9 435.9 493.8 434.8 494.5C433.6 495.2 432.1 496.1 431.2 496.5C430.4 496.9 429.2 497.6 428.5 498.0C427.8 498.5 426.4 499.4 425.4 499.9C424.3 500.5 422.7 501.4 421.8 502.0C420.8 502.6 419.2 503.4 418.2 504.0C417.3 504.6 415.8 505.4 414.9 505.9C414.0 506.4 412.2 507.4 411.0 508.1C409.8 508.8 408.5 509.8 408.2 510.3C408.0 510.8 407.1 512.2 406.4 513.4C405.6 514.5 405.0 515.7 405.0 515.9C405.0 516.2 404.6 516.8 404.0 517.2C403.4 517.7 403.0 518.4 403.0 518.8C403.0 519.1 402.7 519.7 402.3 520.0C401.4 520.7 400.0 523.4 400.0 524.3C400.0 524.7 399.6 525.2 399.0 525.5C398.4 525.8 398.0 526.3 398.0 526.7C398.0 527.1 397.7 527.7 397.2 528.0C396.8 528.4 396.0 529.6 395.5 530.8C395.0 531.9 394.2 533.1 393.8 533.5C393.3 533.8 393.0 534.4 393.0 534.7C393.0 535.1 392.6 535.8 392.0 536.2C391.4 536.7 391.0 537.4 391.0 537.6C391.0 537.9 390.3 539.1 389.5 540.2C388.7 541.4 388.0 542.6 388.0 542.9C388.0 543.1 387.6 543.8 387.0 544.2C386.4 544.7 386.0 545.3 386.0 545.6C386.0 545.8 385.3 547.0 384.5 548.2C383.7 549.4 383.0 550.6 383.0 550.9C383.0 551.1 382.6 551.8 382.0 552.2C381.4 552.7 381.0 553.4 381.0 553.8C381.0 554.1 380.7 554.7 380.2 555.0C379.8 555.4 379.0 556.6 378.5 557.8C378.0 558.9 377.2 560.1 376.8 560.5C376.3 560.8 376.0 561.4 376.0 561.7C376.0 562.1 375.6 562.8 375.0 563.2C374.4 563.7 374.0 564.4 374.0 564.6C374.0 564.9 373.3 566.1 372.5 567.3C371.7 568.5 371.0 569.7 371.0 569.9C371.0 570.2 370.6 570.8 370.0 571.2C369.4 571.7 369.0 572.4 369.0 572.6C369.0 572.9 368.3 574.1 367.5 575.2C366.7 576.4 366.0 577.6 366.0 577.9C366.0 578.1 365.6 578.8 365.0 579.2C364.4 579.7 364.0 580.3 364.0 580.6C364.0 580.8 363.3 582.0 362.5 583.2C361.7 584.4 361.0 585.6 361.0 585.9C361.0 586.1 360.6 586.8 360.0 587.2C359.4 587.7 359.0 588.4 359.0 588.8C359.0 589.1 358.7 589.7 358.2 590.0C357.8 590.4 357.1 591.5 356.6 592.4C355.5 594.8 353.0 598.0 352.2 598.0C351.9 598.0 351.3 598.3 351.0 598.8C350.4 599.5 349.8 599.6 348.5 599.1Z"/><path fill="#d4d8d9" fill-rule="evenodd" d="M500.7 691.6C500.2 691.5 498.5 691.2 497.0 691.0C493.6 690.3 489.0 690.0 476.2 689.7C470.8 689.6 465.5 689.3 464.5 689.0C461.5 688.2 454.6 687.5 449.0 687.5C443.6 687.5 441.5 687.2 441.5 686.4C441.5 686.2 442.0 686.0 442.7 686.0C443.4 686.0 444.0 685.7 444.1 685.4C444.3 685.0 444.7 685.1 445.4 685.9C446.4 687.0 448.0 687.4 448.0 686.5C448.0 686.2 448.4 686.0 449.0 686.0C449.6 686.0 450.0 686.2 450.0 686.5C450.0 686.8 451.3 687.0 453.0 687.0C454.7 687.0 456.0 686.8 456.0 686.5C456.0 686.2 456.4 686.0 457.0 686.0C457.6 686.0 458.0 686.2 458.0 686.5C458.0 686.8 459.0 687.0 460.3 687.0C461.7 687.0 462.9 687.3 463.3 687.8C463.8 688.2 464.5 688.4 465.1 688.2C465.6 688.1 466.0 688.1 466.0 688.4C466.0 688.6 466.3 688.8 466.8 688.8C467.2 688.8 467.5 688.6 467.5 688.4C467.5 688.2 468.1 688.0 468.8 688.0C469.4 688.0 470.0 688.2 470.0 688.6C470.0 688.9 470.4 689.0 470.8 688.8C472.4 688.2 478.0 688.0 478.0 688.5C478.0 688.8 478.4 689.0 479.0 689.0C479.6 689.0 480.0 688.8 480.0 688.5C480.0 688.2 480.4 688.0 481.0 688.0C481.6 688.0 482.0 688.2 482.0 688.5C482.0 689.2 483.9 689.1 484.1 688.4C484.3 687.9 484.5 688.0 485.1 688.5C485.9 689.3 490.0 689.3 490.0 688.4C490.0 687.6 491.8 688.0 492.5 689.0C493.3 690.1 497.0 690.5 497.0 689.5C497.0 689.2 497.3 689.0 497.8 689.0C498.8 689.0 502.0 685.8 502.0 684.8C502.0 684.2 502.5 684.0 504.0 684.0C505.7 684.0 506.0 684.2 506.0 685.0C506.0 685.7 506.3 686.0 507.0 686.0C507.7 686.0 508.0 686.3 508.0 687.0C508.0 687.7 507.7 688.0 507.0 688.0C506.3 688.0 506.0 688.3 506.0 689.1C506.0 690.3 506.1 690.3 510.0 690.1C512.4 690.1 514.0 690.2 514.0 690.5C514.0 690.8 514.5 691.0 515.0 691.0C515.5 691.0 516.0 690.8 516.0 690.4C516.0 689.9 517.5 690.0 522.1 690.7C523.2 690.9 524.0 690.8 524.0 690.6C524.0 690.0 529.7 690.1 530.1 690.7C530.4 691.1 530.8 691.1 531.5 690.6C532.0 690.3 532.8 690.0 533.2 690.0C533.6 690.0 534.0 690.3 534.1 690.6C534.3 691.1 534.6 691.1 535.4 690.6C536.0 690.3 536.8 690.0 537.2 690.0C537.6 690.0 538.0 690.3 538.1 690.6C538.3 691.1 538.6 691.1 539.4 690.6C540.6 689.9 542.0 689.8 542.0 690.4C542.0 690.9 547.3 690.9 547.8 690.4C548.0 690.2 548.6 690.0 549.1 690.0C549.7 690.0 550.0 689.6 550.0 689.0C550.0 688.5 550.2 688.0 550.5 688.0C550.8 688.0 551.0 688.5 551.0 689.0C551.0 689.5 550.8 690.0 550.5 690.0C550.2 690.0 550.0 690.2 550.0 690.5C550.0 691.2 557.7 691.1 559.6 690.4C560.6 690.0 561.4 690.0 562.3 690.4C563.4 691.0 563.7 690.9 565.0 689.5C566.6 687.8 568.0 687.5 568.0 689.0C568.0 689.5 567.8 690.0 567.5 690.0C567.2 690.0 567.0 690.2 567.0 690.5C567.0 691.2 568.9 691.1 569.2 690.4C569.4 689.9 569.6 689.9 569.8 690.4C570.1 691.1 571.8 691.2 572.1 690.5C572.3 689.9 574.0 690.4 574.0 691.1C574.0 691.6 573.4 691.6 543.3 691.5C527.9 691.5 520.1 691.3 519.6 690.9C519.2 690.5 518.8 690.5 518.4 690.9C517.8 691.4 503.2 692.0 500.7 691.6ZM576.1 691.6C575.1 691.4 575.1 691.4 575.8 690.6C576.5 690.0 576.9 689.9 578.1 690.4C578.9 690.7 579.9 690.8 580.3 690.7C581.1 690.4 581.3 689.0 580.5 689.0C579.8 689.0 579.9 687.5 580.7 686.7C581.7 685.7 581.9 685.8 582.1 687.4C582.2 688.6 582.5 688.8 584.6 688.9C585.9 689.0 587.0 689.3 587.0 689.6C587.0 689.9 587.3 690.0 587.8 689.8C588.2 689.6 588.4 689.7 588.2 690.0C588.1 690.3 586.6 690.5 585.1 690.5C583.5 690.5 582.0 690.7 581.7 690.9C581.2 691.5 577.7 691.9 576.1 691.6ZM504.0 689.2C504.0 688.3 504.3 688.0 505.0 688.0C505.7 688.0 506.0 687.7 506.0 687.0C506.0 686.2 505.7 686.0 504.0 686.0C502.3 686.0 502.0 686.2 502.0 687.0C502.0 687.7 501.7 688.0 501.0 688.0C499.9 688.0 499.6 689.7 500.6 690.2C502.5 690.9 504.0 690.5 504.0 689.2ZM605.2 689.6C605.1 689.5 601.6 689.4 597.4 689.5C589.9 689.5 589.8 689.5 590.9 688.6C591.5 688.1 592.0 687.3 592.0 686.8C592.0 686.3 592.4 686.0 593.0 686.0C593.8 686.0 594.0 686.3 594.0 687.5C594.0 689.0 594.7 689.5 595.2 688.4C595.3 688.0 595.6 687.9 595.8 688.2C596.3 688.9 600.0 689.0 600.0 688.4C600.0 688.2 600.5 688.0 601.0 688.0C601.5 688.0 602.0 688.2 602.0 688.4C602.0 688.6 603.1 688.8 604.5 688.9C606.1 689.0 607.0 688.8 607.0 688.4C607.0 688.1 607.6 688.0 608.9 688.2C609.9 688.4 611.3 688.6 611.9 688.6C612.6 688.6 612.9 688.8 612.7 689.0C612.3 689.4 605.6 689.9 605.2 689.6ZM627.3 687.5C623.1 687.3 622.9 687.2 624.2 686.6C625.1 686.2 625.8 686.1 626.0 686.4C626.1 686.7 628.4 686.9 631.1 686.8C635.8 686.8 637.2 686.4 635.0 685.9C634.5 685.7 634.0 685.2 634.0 684.8C634.0 684.3 633.8 684.1 633.5 684.2C633.2 684.4 633.0 684.3 633.0 684.0C633.0 683.2 631.7 682.0 630.8 682.0C630.3 682.0 630.0 681.6 630.0 681.0C630.0 680.3 630.3 680.0 631.0 680.0C631.6 680.0 632.0 680.3 632.0 680.8C632.0 681.2 632.3 681.9 632.7 682.3C633.5 683.1 635.0 683.2 635.0 682.5C635.0 682.2 635.7 682.0 636.5 682.0C637.5 682.0 638.0 682.2 638.0 682.8C638.0 683.3 637.7 683.5 637.0 683.2C635.9 682.9 635.7 683.3 636.6 684.2C637.4 685.0 644.0 685.2 644.0 684.5C644.0 683.7 646.6 684.1 646.9 684.9C647.0 685.3 646.2 685.5 643.8 685.5C641.9 685.5 640.5 685.7 640.5 686.0C640.5 686.3 639.8 686.5 638.9 686.5C637.9 686.5 637.0 686.7 636.7 687.0C636.0 687.6 632.3 687.9 627.3 687.5ZM417.2 683.5C415.6 683.3 413.4 682.8 412.3 682.3C411.2 681.9 409.4 681.5 408.1 681.5C405.9 681.5 403.2 680.9 401.4 679.9C400.9 679.7 399.7 679.5 398.6 679.5C396.3 679.5 394.9 678.8 396.5 678.4C397.3 678.1 397.4 677.8 397.2 676.5C396.9 675.1 397.0 674.9 397.7 675.2C398.2 675.3 398.7 675.5 398.8 675.5C398.9 675.5 399.0 675.7 399.0 676.0C399.0 676.8 400.3 678.0 401.2 678.0C401.6 678.0 402.0 678.2 402.0 678.5C402.0 678.8 402.4 679.0 403.0 679.0C403.6 679.0 404.0 679.3 404.0 679.8C404.0 680.3 404.3 680.5 405.0 680.2C405.6 680.1 406.0 680.2 406.0 680.5C406.0 680.8 406.4 681.0 407.0 681.0C407.6 681.0 408.0 680.8 408.0 680.5C408.0 680.2 408.4 680.0 409.0 680.0C409.6 680.0 410.0 680.2 410.0 680.5C410.0 680.8 410.9 681.0 412.0 681.0C413.4 681.0 414.0 681.2 414.0 681.7C414.0 682.2 414.8 682.4 417.4 682.3C420.6 682.2 423.0 682.7 423.0 683.6C423.0 684.0 421.9 684.0 417.2 683.5ZM691.9 675.0C692.5 674.7 693.0 674.3 693.0 674.0C693.0 673.2 694.3 672.0 695.2 672.0C695.7 672.0 696.0 671.6 696.0 671.0C696.0 670.5 696.2 670.0 696.5 670.0C696.8 670.0 697.0 670.5 697.0 671.0C697.0 671.5 696.8 672.0 696.5 672.0C696.2 672.0 696.0 672.2 696.0 672.5C696.0 672.7 696.5 672.9 697.0 672.9C698.0 672.8 698.3 672.0 698.1 669.9C698.0 669.3 698.4 669.0 699.0 669.0C699.6 669.0 700.0 669.2 700.0 669.5C700.0 669.7 700.5 670.0 701.0 670.1C702.1 670.2 702.1 670.2 701.1 671.2C699.5 672.8 698.6 673.5 698.1 673.5C697.9 673.5 696.8 674.0 695.8 674.5C694.7 675.0 693.1 675.5 692.3 675.5C690.9 675.4 690.8 675.4 691.9 675.0ZM382.0 674.0C382.0 673.8 381.5 673.4 380.9 673.2C379.0 672.6 376.1 670.3 375.8 669.1C375.3 667.5 375.4 667.3 376.0 667.1C376.4 666.9 376.5 667.2 376.2 668.0C376.0 668.8 376.1 669.0 376.4 668.8C376.8 668.6 377.0 668.7 377.0 669.0C377.0 669.8 379.4 672.1 380.0 671.8C380.2 671.6 380.7 671.9 381.0 672.4C381.4 673.0 381.6 673.1 381.8 672.6C382.0 672.3 382.5 672.0 383.0 672.0C383.7 672.0 384.0 671.6 384.0 670.8C384.0 669.1 384.5 668.0 385.3 668.0C385.8 668.0 386.0 668.6 386.0 670.0C386.0 671.7 385.8 672.0 385.0 672.0C384.4 672.0 384.0 672.3 384.0 672.8C384.0 673.4 383.7 673.5 382.9 673.2C381.9 672.9 381.8 672.9 382.4 673.7C382.9 674.2 382.9 674.5 382.6 674.5C382.3 674.5 382.0 674.3 382.0 674.0ZM702.3 669.2C702.2 669.0 702.0 668.5 702.0 668.0C702.0 667.6 701.5 666.9 701.0 666.5C700.5 666.1 700.0 665.5 700.0 665.1C700.0 664.4 699.2 664.3 698.7 665.0C698.5 665.4 698.2 665.4 697.8 665.0C697.4 664.6 697.4 664.3 698.0 664.0C698.4 663.8 698.6 663.4 698.4 663.2C698.1 663.0 697.7 663.1 697.4 663.4C696.5 664.3 696.0 664.1 696.0 663.1C696.0 662.4 695.5 662.2 694.1 662.1C693.1 662.0 692.2 661.7 692.1 661.5C692.0 661.2 691.5 661.0 691.0 661.0C690.5 661.0 690.0 660.7 689.8 660.3C689.7 659.8 689.2 659.6 688.8 659.8C688.3 660.0 688.0 659.9 688.0 659.6C688.0 659.2 687.5 659.0 687.0 659.0C686.5 659.0 686.0 659.2 686.0 659.5C686.0 659.8 686.5 660.0 687.0 660.0C687.7 660.0 688.0 660.3 688.0 661.0C688.0 661.7 687.7 662.0 687.0 662.0C686.4 662.0 686.0 661.7 686.0 661.2C686.0 660.4 685.4 659.7 683.5 658.4C682.3 657.5 682.3 657.5 683.4 657.5C684.0 657.5 684.6 657.7 684.7 657.9C684.9 658.2 685.9 658.5 687.0 658.6C688.2 658.8 689.5 659.2 689.9 659.6C690.4 660.0 691.5 660.5 692.4 660.7C696.3 661.4 697.0 661.6 697.0 662.0C697.0 662.2 697.5 662.5 698.1 662.7C699.2 663.0 702.5 665.7 702.5 666.3C702.5 666.5 702.9 666.9 703.4 667.3C704.2 667.9 704.2 668.0 703.5 668.7C703.0 669.2 702.5 669.4 702.3 669.2ZM381.0 664.4C381.0 664.1 380.5 664.0 379.9 664.2C378.8 664.5 378.8 664.4 380.0 663.5C380.7 663.0 381.7 662.5 382.2 662.5C382.7 662.5 383.6 662.1 384.3 661.6C385.0 661.0 386.3 660.5 387.4 660.3C388.4 660.1 389.6 659.6 390.0 659.3C391.1 658.3 395.1 658.0 394.8 658.9C394.6 659.3 394.5 659.7 394.5 659.8C394.5 659.9 394.2 660.0 393.8 660.0C393.3 660.0 393.0 659.8 393.0 659.5C393.0 659.2 392.8 659.0 392.5 659.0C392.2 659.0 392.0 659.5 392.0 660.0C392.0 660.9 391.7 661.0 389.1 661.0C386.8 661.0 386.1 661.2 385.5 662.0C385.1 662.5 384.5 663.0 384.2 663.0C383.9 663.0 383.5 663.5 383.4 664.0C383.1 665.1 381.0 665.4 381.0 664.4ZM397.0 657.3C397.3 656.9 398.4 656.5 399.4 656.4C400.4 656.2 402.3 655.8 403.5 655.5C404.7 655.2 407.2 654.7 409.0 654.5C410.8 654.2 412.9 653.9 413.8 653.8C415.3 653.5 414.7 653.9 412.1 654.7C411.5 654.9 411.0 655.3 411.0 655.6C411.0 655.8 409.6 656.0 408.0 656.0C406.4 656.0 405.0 656.2 405.0 656.5C405.0 656.7 403.9 656.9 402.6 656.9C401.3 656.9 400.2 657.2 400.1 657.5C400.0 657.8 399.1 658.0 398.1 658.0C396.7 658.0 396.5 657.9 397.0 657.3ZM677.3 657.1C675.6 657.0 674.1 656.6 673.6 656.2C673.2 655.8 672.0 655.5 670.8 655.5C666.8 655.5 664.1 655.0 663.9 654.0C663.6 653.2 663.8 653.2 666.2 653.8C667.6 654.2 669.6 654.5 670.6 654.5C672.3 654.5 674.2 655.2 675.0 656.0C675.1 656.1 676.5 656.3 678.0 656.4C679.5 656.5 681.1 656.8 681.5 657.0C682.1 657.4 682.0 657.5 681.2 657.4C680.7 657.3 678.9 657.2 677.3 657.1ZM656.0 653.5C656.0 653.2 654.9 653.0 653.5 653.0C651.5 653.0 651.0 652.8 651.0 652.2C651.0 651.5 651.4 651.4 653.4 651.7C654.7 651.9 657.3 652.2 659.1 652.3C661.5 652.6 662.5 652.8 662.5 653.3C662.5 654.1 660.2 654.3 659.7 653.5C659.5 653.2 659.1 653.2 658.5 653.5C657.3 654.1 656.0 654.1 656.0 653.5ZM640.0 651.6C640.0 651.3 639.3 651.0 638.5 651.0C637.7 651.0 637.0 650.8 637.0 650.6C637.0 649.9 634.3 648.8 634.1 649.5C633.9 650.2 632.3 650.1 631.6 649.4C631.1 648.9 630.9 648.9 630.4 649.4C629.7 650.1 627.0 650.2 627.0 649.5C627.0 649.2 626.8 649.0 626.5 649.0C626.2 649.0 626.0 649.4 626.0 649.8C626.0 650.5 625.9 650.5 625.0 649.9C624.4 649.6 624.0 649.0 624.0 648.8C624.0 648.2 635.0 648.3 635.7 649.0C636.7 649.7 641.5 650.5 645.2 650.5C647.3 650.5 649.1 650.7 649.2 651.0C649.6 651.6 648.5 652.3 648.1 651.7C647.7 651.1 643.7 651.2 641.4 651.8C640.5 652.0 640.0 651.9 640.0 651.6ZM612.1 648.6C612.2 647.7 612.0 647.2 611.4 647.1C610.9 647.0 610.5 647.2 610.5 647.5C610.5 647.8 609.9 648.0 609.2 648.0C608.6 648.0 608.0 647.8 608.0 647.6C608.0 647.4 606.6 647.2 605.0 647.1C603.3 647.1 602.0 647.2 602.0 647.5C602.0 648.2 600.7 648.1 599.4 647.4C598.6 646.9 598.3 646.9 598.1 647.4C597.8 648.3 596.0 648.2 596.0 647.2C596.0 646.3 612.7 646.1 613.2 647.0C613.4 647.3 614.1 647.5 614.8 647.5C615.5 647.5 616.0 647.8 616.0 648.2C616.0 648.7 615.6 649.0 615.0 649.0C614.5 649.0 614.0 649.2 614.0 649.5C614.0 649.8 613.5 650.0 613.0 650.0C612.1 650.0 612.0 649.7 612.1 648.6ZM512.2 647.0C512.6 645.9 510.6 644.5 510.1 645.4C509.7 645.9 502.5 646.1 500.9 645.7C498.0 644.9 501.8 644.5 511.4 644.6C517.4 644.6 521.7 644.7 521.1 644.9C520.5 645.0 520.0 645.3 520.0 645.5C520.0 645.8 519.1 646.0 518.0 646.0C516.9 646.0 516.0 645.8 516.0 645.5C516.0 645.2 515.5 645.0 515.0 645.0C514.2 645.0 514.0 645.3 514.0 646.5C514.0 647.7 513.8 648.0 513.0 648.0C512.2 648.0 512.0 647.8 512.2 647.0ZM524.0 646.5C524.0 645.7 523.7 645.0 523.4 644.8C523.0 644.7 532.4 644.5 544.2 644.5C575.1 644.4 578.6 644.5 580.4 645.1C582.2 645.6 582.6 647.0 581.0 647.0C580.4 647.0 580.0 646.7 580.0 646.2C580.0 645.7 579.7 645.6 578.8 645.8C578.1 645.9 577.1 645.8 576.5 645.5C575.2 644.8 573.0 645.3 573.0 646.3C573.0 646.7 572.8 647.0 572.5 647.0C572.2 647.0 572.0 646.5 572.0 646.0C572.0 645.0 570.2 644.5 569.9 645.5C569.8 645.8 569.1 645.8 568.0 645.4C566.7 644.9 566.3 644.9 566.1 645.4C565.9 646.1 564.0 646.2 564.0 645.4C564.0 645.1 563.7 645.0 563.1 645.3C561.9 645.8 556.3 645.9 556.0 645.4C555.8 645.2 554.9 645.3 554.0 645.6C552.7 646.1 552.3 646.1 552.1 645.6C551.9 644.9 548.0 644.8 548.0 645.5C548.0 645.9 546.2 646.0 542.5 645.9C539.5 645.8 537.0 645.6 537.0 645.5C537.0 645.0 530.8 645.2 530.0 645.7C529.6 646.0 529.2 646.0 529.1 645.6C528.8 644.7 526.0 644.8 526.0 645.8C526.0 646.5 524.9 648.0 524.3 648.0C524.1 648.0 524.0 647.3 524.0 646.5ZM349.1 565.9C349.1 550.8 348.9 538.5 348.7 538.5C348.6 538.5 348.0 538.7 347.5 539.0C346.9 539.3 346.5 539.3 346.5 539.1C346.5 538.5 348.6 537.9 349.1 538.4C349.3 538.6 349.4 551.1 349.4 566.0L349.2 593.2L349.1 565.9ZM773.2 569.5C773.2 563.0 773.4 557.8 773.6 558.1C773.7 558.4 774.0 558.5 774.2 558.4C774.3 558.3 774.9 558.6 775.4 559.0C775.9 559.4 776.6 559.8 777.0 559.9C777.4 560.0 777.9 560.3 778.1 560.7C778.3 561.0 778.5 561.0 778.5 560.8C778.5 560.5 778.9 560.7 779.4 561.1C779.9 561.5 780.9 562.1 781.6 562.5C782.4 562.9 783.0 563.4 783.0 563.6C783.0 563.9 783.2 563.9 783.5 563.8C783.7 563.6 784.3 563.8 784.7 564.3C785.1 564.7 785.5 564.9 785.5 564.7C785.5 564.5 785.9 564.7 786.4 565.1C786.9 565.5 787.9 566.1 788.6 566.5C789.4 566.9 790.0 567.4 790.0 567.6C790.0 567.9 790.2 567.9 790.4 567.8C790.6 567.7 791.6 568.0 792.5 568.6C794.2 569.6 794.2 569.6 793.0 570.6C791.5 571.8 784.9 575.2 784.4 575.1C784.2 575.0 784.0 575.2 784.0 575.5C784.0 576.0 778.0 579.3 777.4 579.1C777.2 579.0 777.0 579.2 777.0 579.4C777.0 579.6 776.3 580.2 775.5 580.7C774.4 581.3 774.0 581.4 774.0 580.9C774.0 580.4 773.9 580.4 773.6 580.8C773.4 581.1 773.2 576.0 773.2 569.5ZM819.7 481.8C819.7 436.6 819.8 418.3 819.9 440.9C819.9 463.6 819.9 500.5 819.9 522.9C819.8 545.4 819.7 526.9 819.7 481.8ZM825.4 479.6C825.5 433.5 825.4 395.4 825.2 395.0C825.0 394.6 824.8 393.8 824.7 393.2C824.7 392.2 823.6 388.4 823.0 386.8C822.3 385.0 821.9 383.8 821.7 383.2C821.7 382.9 820.8 381.5 819.8 380.0C818.8 378.6 818.0 377.2 818.0 377.0C818.0 376.4 809.4 366.6 809.2 367.0C809.1 367.1 808.2 366.5 807.2 365.5C806.1 364.5 805.2 363.8 805.1 363.9C805.0 364.0 804.4 363.7 803.8 363.2C803.2 362.7 802.4 362.2 802.0 362.1C801.6 362.0 801.1 361.7 800.9 361.4C800.8 361.1 800.6 361.0 800.4 361.1C800.1 361.3 796.0 358.8 796.0 358.4C796.0 358.1 795.8 358.1 795.5 358.2C795.3 358.4 794.7 358.2 794.3 357.7C793.9 357.3 793.5 357.1 793.5 357.3C793.5 357.5 793.1 357.3 792.6 356.9C792.1 356.5 791.1 355.9 790.4 355.5C789.6 355.1 789.0 354.6 789.0 354.4C789.0 354.1 788.8 354.1 788.5 354.2C788.3 354.4 787.7 354.2 787.3 353.7C786.9 353.3 786.5 353.1 786.5 353.3C786.5 353.5 786.1 353.3 785.6 352.9C785.1 352.5 784.1 351.9 783.4 351.5C782.6 351.1 782.0 350.6 782.0 350.4C782.0 350.1 781.8 350.1 781.5 350.2C781.3 350.4 780.8 350.2 780.4 349.8C780.0 349.5 779.5 349.1 779.2 349.1C779.0 349.0 778.3 348.6 777.7 348.1C777.1 347.6 776.4 347.2 776.0 347.1C775.6 347.0 775.1 346.7 774.9 346.4C774.8 346.1 774.4 345.9 774.2 345.9C773.4 345.9 770.0 343.8 770.0 343.4C770.0 343.1 769.8 343.1 769.5 343.2C769.3 343.4 768.7 343.2 768.3 342.7C767.9 342.3 767.5 342.1 767.5 342.3C767.5 342.5 767.1 342.3 766.6 341.9C766.1 341.5 765.1 340.9 764.4 340.5C763.6 340.1 763.0 339.6 763.0 339.4C763.0 339.1 762.8 339.1 762.5 339.2C762.3 339.4 761.8 339.2 761.4 338.8C761.0 338.5 760.6 338.2 760.4 338.2C760.2 338.2 759.5 337.8 758.9 337.2C758.2 336.7 757.4 336.2 757.0 336.1C756.6 336.0 756.1 335.7 755.9 335.4C755.8 335.1 755.4 334.9 755.2 334.9C754.4 334.9 751.0 332.8 751.0 332.4C751.0 332.1 750.8 332.1 750.5 332.2C750.3 332.4 749.7 332.2 749.3 331.7C748.9 331.3 748.5 331.1 748.5 331.3C748.5 331.5 748.1 331.3 747.6 330.9C747.1 330.5 746.1 329.9 745.4 329.5C744.6 329.1 744.0 328.6 744.0 328.4C744.0 328.1 743.8 328.1 743.5 328.2C743.3 328.4 742.7 328.2 742.3 327.7C741.9 327.3 741.5 327.1 741.5 327.3C741.5 327.5 741.1 327.3 740.6 326.9C740.1 326.5 739.1 325.9 738.4 325.5C737.6 325.1 737.0 324.6 737.0 324.4C737.0 324.1 736.8 324.1 736.5 324.2C736.3 324.4 735.7 324.2 735.3 323.7C734.9 323.3 734.4 323.0 734.3 323.1C734.2 323.2 733.5 322.8 732.9 322.2C732.2 321.7 731.4 321.2 731.0 321.1C730.6 321.0 730.1 320.7 729.9 320.4C729.8 320.1 729.5 319.9 729.3 320.0C728.7 320.1 725.0 317.8 725.0 317.4C725.0 317.1 724.8 317.1 724.5 317.2C724.3 317.4 723.7 317.2 723.3 316.7C722.9 316.3 722.5 316.1 722.5 316.3C722.5 316.5 722.1 316.3 721.6 315.9C721.1 315.5 720.1 314.9 719.4 314.5C718.6 314.1 718.0 313.6 718.0 313.4C718.0 313.1 717.8 313.1 717.5 313.2C717.3 313.4 716.7 313.2 716.3 312.7C715.9 312.3 715.5 312.1 715.5 312.3C715.5 312.5 715.1 312.3 714.6 311.9C714.1 311.5 713.1 310.9 712.4 310.5C711.6 310.1 711.0 309.6 711.0 309.4C711.0 309.1 710.8 309.1 710.5 309.2C710.3 309.4 709.7 309.2 709.3 308.7C708.9 308.3 708.4 308.0 708.2 308.0C708.1 308.1 707.4 307.7 706.8 307.2C706.2 306.7 705.4 306.2 705.0 306.1C704.6 306.0 704.1 305.7 703.9 305.4C703.8 305.1 703.5 304.9 703.3 305.0C702.7 305.1 699.0 302.8 699.0 302.4C699.0 302.1 698.8 302.1 698.5 302.2C698.3 302.4 697.7 302.2 697.3 301.7C696.9 301.3 696.5 301.1 696.5 301.3C696.5 301.5 696.1 301.3 695.6 300.9C695.1 300.5 694.1 299.9 693.4 299.5C692.6 299.1 692.0 298.6 692.0 298.4C692.0 298.1 691.8 298.1 691.5 298.2C691.3 298.4 690.7 298.2 690.3 297.7C689.9 297.3 689.4 297.0 689.2 297.0C689.1 297.1 688.4 296.7 687.8 296.2C687.2 295.7 686.4 295.2 686.0 295.1C685.6 295.0 685.1 294.7 684.9 294.4C684.8 294.1 684.5 293.9 684.3 294.0C683.7 294.1 680.0 291.8 680.0 291.4C680.0 291.1 679.8 291.1 679.5 291.2C679.3 291.4 678.7 291.2 678.3 290.7C677.9 290.3 677.5 290.1 677.5 290.3C677.5 290.5 677.1 290.3 676.6 289.9C676.1 289.5 675.1 288.9 674.4 288.5C673.6 288.1 673.0 287.6 673.0 287.4C673.0 287.1 672.8 287.1 672.5 287.2C672.3 287.4 671.7 287.2 671.3 286.7C670.9 286.3 670.5 286.1 670.5 286.3C670.5 286.5 670.1 286.3 669.6 285.9C669.1 285.5 668.1 284.9 667.4 284.5C666.6 284.1 666.0 283.6 666.0 283.4C666.0 283.1 665.8 283.1 665.5 283.2C665.3 283.4 664.7 283.1 664.2 282.6C663.7 282.1 663.2 281.8 663.1 281.9C663.0 282.0 662.4 281.7 661.8 281.2C661.2 280.7 660.4 280.2 660.0 280.1C659.6 280.0 659.1 279.7 658.9 279.4C658.8 279.1 658.5 278.9 658.3 279.0C657.7 279.1 654.0 276.8 654.0 276.4C654.0 276.1 653.8 276.1 653.5 276.2C653.3 276.4 652.7 276.2 652.3 275.7C651.9 275.3 651.5 275.1 651.5 275.3C651.5 275.5 651.1 275.3 650.6 274.9C650.1 274.5 649.1 273.9 648.4 273.5C647.6 273.1 647.0 272.6 647.0 272.4C647.0 272.1 646.8 272.1 646.5 272.2C646.3 272.4 645.7 272.2 645.3 271.7C644.9 271.3 644.5 271.1 644.5 271.3C644.5 271.5 644.1 271.3 643.6 270.9C643.1 270.5 642.1 269.9 641.4 269.5C640.6 269.1 640.0 268.6 640.0 268.4C640.0 268.1 639.8 268.1 639.5 268.2C639.3 268.4 638.7 268.1 638.2 267.6C637.7 267.1 637.2 266.8 637.1 266.9C637.0 267.0 636.4 266.7 635.8 266.2C635.2 265.7 634.4 265.2 634.0 265.1C633.6 265.0 633.1 264.7 632.9 264.4C632.8 264.1 632.5 263.9 632.3 264.0C631.7 264.1 628.0 261.8 628.0 261.4C628.0 261.1 627.8 261.1 627.5 261.2C627.3 261.4 626.7 261.2 626.3 260.7C625.9 260.3 625.5 260.1 625.5 260.3C625.5 260.5 625.1 260.3 624.6 259.9C624.1 259.5 623.1 258.9 622.4 258.5C621.6 258.1 621.0 257.6 621.0 257.4C621.0 257.1 620.8 257.1 620.5 257.2C620.3 257.4 619.7 257.1 619.2 256.6C618.7 256.1 618.2 255.8 618.1 255.9C618.0 256.0 617.4 255.7 616.8 255.2C616.2 254.7 615.4 254.2 615.0 254.1C614.6 254.0 614.1 253.7 613.9 253.4C613.8 253.1 613.5 252.9 613.3 253.0C612.7 253.1 609.0 250.8 609.0 250.4C609.0 250.1 608.8 250.1 608.5 250.2C608.3 250.4 607.7 250.2 607.3 249.7C606.9 249.3 606.5 249.1 606.5 249.3C606.5 249.5 606.1 249.3 605.6 248.9C605.1 248.5 604.1 247.9 603.4 247.5C602.6 247.1 602.0 246.6 602.0 246.4C602.0 246.1 601.8 246.1 601.5 246.2C601.3 246.4 600.7 246.2 600.3 245.7C599.9 245.3 599.5 245.1 599.5 245.3C599.5 245.5 599.1 245.3 598.6 245.0C597.1 243.7 595.6 243.0 594.5 243.0C593.0 243.0 593.3 242.4 595.4 241.1C605.1 235.2 606.6 234.5 608.5 234.5C609.3 234.5 610.1 234.3 610.2 234.1C610.5 233.6 617.6 233.9 618.0 234.4C618.1 234.6 618.8 234.8 619.5 234.9C620.2 235.0 620.8 235.3 620.9 235.6C621.0 235.8 621.3 235.9 621.5 235.7C621.7 235.6 622.3 235.9 622.8 236.4C623.3 236.9 623.8 237.2 623.9 237.1C624.0 237.0 624.6 237.3 625.2 237.8C625.8 238.3 626.6 238.8 627.0 238.9C627.4 239.0 627.9 239.3 628.1 239.7C628.3 240.0 628.5 240.0 628.5 239.8C628.5 239.5 628.9 239.7 629.4 240.1C629.9 240.5 630.9 241.1 631.6 241.5C632.4 241.9 633.0 242.4 633.0 242.6C633.0 242.9 633.2 242.9 633.5 242.8C633.7 242.6 634.3 242.8 634.7 243.3C635.1 243.7 635.5 243.9 635.5 243.7C635.5 243.5 635.9 243.7 636.4 244.1C636.9 244.5 637.9 245.1 638.6 245.5C639.4 245.9 640.0 246.4 640.0 246.6C640.0 246.9 640.2 246.9 640.5 246.8C640.7 246.6 641.3 246.9 641.8 247.4C642.3 247.9 642.8 248.2 642.9 248.1C643.0 248.0 643.6 248.3 644.2 248.8C644.8 249.3 645.6 249.8 646.0 249.9C646.4 250.0 646.9 250.3 647.1 250.7C647.3 251.0 647.5 251.0 647.5 250.8C647.5 250.5 647.9 250.7 648.4 251.1C648.9 251.5 649.9 252.1 650.6 252.5C651.4 252.9 652.0 253.4 652.0 253.6C652.0 253.9 652.2 253.9 652.5 253.8C652.7 253.6 653.3 253.8 653.7 254.3C654.1 254.7 654.5 254.9 654.5 254.7C654.5 254.5 654.9 254.7 655.4 255.1C655.9 255.5 656.9 256.1 657.6 256.5C658.4 256.9 659.0 257.4 659.0 257.6C659.0 257.9 659.2 257.9 659.5 257.8C659.7 257.6 660.2 257.8 660.6 258.2C661.0 258.5 661.4 258.8 661.7 258.9C661.9 258.9 662.6 259.3 663.2 259.8C663.8 260.3 664.6 260.8 665.0 260.9C665.4 261.0 665.9 261.3 666.1 261.7C666.3 262.0 666.5 262.0 666.5 261.8C666.5 261.5 666.9 261.7 667.4 262.1C667.9 262.5 668.9 263.1 669.6 263.5C670.4 263.9 671.0 264.4 671.0 264.6C671.0 264.9 671.2 264.9 671.5 264.8C671.7 264.6 672.3 264.8 672.7 265.3C673.1 265.7 673.5 265.9 673.5 265.7C673.5 265.5 673.9 265.7 674.4 266.1C674.9 266.5 675.9 267.1 676.6 267.5C677.4 267.9 678.0 268.4 678.0 268.6C678.0 268.9 678.2 268.9 678.5 268.8C678.7 268.6 679.3 268.9 679.8 269.4C680.3 269.9 680.8 270.2 680.9 270.1C681.0 270.0 681.6 270.3 682.2 270.8C682.8 271.3 683.6 271.8 684.0 271.9C684.4 272.0 684.9 272.3 685.1 272.7C685.3 273.0 685.5 273.0 685.5 272.8C685.5 272.5 685.9 272.7 686.4 273.1C686.9 273.5 687.9 274.1 688.6 274.5C689.4 274.9 690.0 275.4 690.0 275.6C690.0 275.9 690.2 275.9 690.5 275.8C690.7 275.6 691.3 275.8 691.7 276.3C692.1 276.7 692.6 277.0 692.8 277.0C692.9 276.9 693.6 277.3 694.2 277.8C694.8 278.3 695.6 278.8 696.0 278.9C696.4 279.0 696.9 279.3 697.1 279.6C697.2 279.9 697.5 280.1 697.7 280.0C698.3 279.9 702.0 282.2 702.0 282.6C702.0 282.9 702.2 282.9 702.5 282.8C702.7 282.6 703.3 282.8 703.7 283.3C704.1 283.7 704.5 283.9 704.5 283.7C704.5 283.5 704.9 283.7 705.4 284.1C705.9 284.5 706.9 285.1 707.6 285.5C708.4 285.9 709.0 286.4 709.0 286.6C709.0 286.9 709.2 286.9 709.5 286.8C709.7 286.6 710.3 286.8 710.7 287.3C711.1 287.7 711.6 288.0 711.8 288.0C711.9 287.9 712.6 288.3 713.2 288.8C713.8 289.3 714.6 289.8 715.0 289.9C715.4 290.0 715.9 290.3 716.1 290.6C716.2 290.9 716.5 291.1 716.7 291.0C717.3 290.9 721.0 293.2 721.0 293.6C721.0 293.9 721.2 293.9 721.5 293.8C721.7 293.6 722.3 293.8 722.7 294.3C723.1 294.7 723.5 294.9 723.5 294.7C723.5 294.5 723.9 294.7 724.4 295.1C724.9 295.5 725.9 296.1 726.6 296.5C727.4 296.9 728.0 297.4 728.0 297.6C728.0 297.9 728.2 297.9 728.5 297.8C728.7 297.6 729.3 297.8 729.7 298.3C730.1 298.7 730.6 299.0 730.7 298.9C730.8 298.8 731.5 299.2 732.1 299.8C732.8 300.3 733.6 300.8 734.0 300.9C734.4 301.0 734.9 301.3 735.1 301.6C735.2 301.9 735.5 302.1 735.7 302.0C736.3 301.9 740.0 304.2 740.0 304.6C740.0 304.9 740.2 304.9 740.5 304.8C740.7 304.6 741.3 304.8 741.7 305.3C742.1 305.7 742.5 305.9 742.5 305.7C742.5 305.5 742.9 305.7 743.4 306.1C743.9 306.5 744.9 307.1 745.6 307.5C746.4 307.9 747.0 308.4 747.0 308.6C747.0 308.9 747.2 308.9 747.5 308.8C747.7 308.6 748.3 308.8 748.7 309.3C749.1 309.7 749.6 310.0 749.7 309.9C749.8 309.8 750.5 310.2 751.1 310.8C751.8 311.3 752.6 311.8 753.0 311.9C753.4 312.0 753.9 312.3 754.1 312.6C754.2 312.9 754.6 313.1 754.8 313.1C755.6 313.1 759.0 315.2 759.0 315.6C759.0 315.9 759.2 315.9 759.5 315.8C759.7 315.6 760.3 315.8 760.7 316.3C761.1 316.7 761.5 316.9 761.5 316.7C761.5 316.5 761.9 316.7 762.4 317.1C762.9 317.5 763.9 318.1 764.6 318.5C765.4 318.9 766.0 319.4 766.0 319.6C766.0 319.9 766.2 319.9 766.5 319.8C766.7 319.6 767.3 319.9 767.8 320.4C768.3 320.9 768.8 321.2 769.0 321.1C769.1 321.1 769.7 321.4 770.3 321.9C770.9 322.4 771.6 322.8 772.0 322.9C772.4 323.0 772.9 323.3 773.1 323.6C773.2 323.9 773.5 324.1 773.7 324.0C774.3 323.9 778.0 326.2 778.0 326.6C778.0 326.9 778.2 326.9 778.5 326.8C778.7 326.6 779.3 326.8 779.7 327.3C780.1 327.7 780.5 327.9 780.5 327.7C780.5 327.5 780.9 327.7 781.4 328.1C781.9 328.5 782.9 329.1 783.6 329.5C784.4 329.9 785.0 330.4 785.0 330.6C785.0 330.9 785.2 330.9 785.5 330.8C785.7 330.6 786.3 330.9 786.8 331.4C787.3 331.9 787.7 332.1 787.8 332.0C787.9 331.9 788.5 332.2 789.1 332.8C789.8 333.3 790.6 333.8 791.0 333.9C791.4 334.0 791.9 334.3 792.1 334.6C792.2 334.9 792.4 335.0 792.6 334.9C792.9 334.7 797.0 337.2 797.0 337.6C797.0 337.9 797.2 337.9 797.5 337.8C797.7 337.6 798.3 337.8 798.7 338.3C799.1 338.7 799.5 338.9 799.5 338.7C799.5 338.5 799.9 338.7 800.4 339.1C800.9 339.5 801.9 340.1 802.6 340.5C803.4 340.9 804.0 341.4 804.0 341.6C804.0 341.9 804.2 341.9 804.5 341.8C804.7 341.6 805.3 341.9 805.8 342.4C806.3 342.9 806.7 343.1 806.8 343.0C806.9 342.9 807.5 343.2 808.1 343.8C808.8 344.3 809.6 344.8 810.0 344.9C810.4 345.0 810.9 345.3 811.1 345.6C811.2 345.9 811.5 346.1 811.7 346.0C812.3 345.9 816.0 348.2 816.0 348.6C816.0 348.9 816.2 348.9 816.5 348.8C816.7 348.6 817.3 348.8 817.7 349.3C818.1 349.7 818.5 349.9 818.5 349.7C818.5 349.5 818.9 349.7 819.4 350.1C819.9 350.5 820.9 351.1 821.6 351.5C822.4 351.9 823.0 352.4 823.0 352.6C823.0 352.9 823.2 352.9 823.5 352.8C823.7 352.6 824.3 352.9 824.8 353.4C825.3 353.9 825.7 354.1 825.8 354.0C825.9 353.9 826.4 354.2 827.1 354.8C827.7 355.3 828.4 355.8 828.6 355.9C831.1 356.5 840.8 365.6 840.2 366.7C840.0 367.0 840.0 367.1 840.2 366.9C840.9 366.3 847.0 376.7 846.3 377.4C846.1 377.5 846.4 378.2 846.8 378.9C847.2 379.5 847.5 380.2 847.3 380.4C847.2 380.5 847.3 381.1 847.6 381.6C847.8 382.1 848.2 383.6 848.3 384.9C848.4 386.2 848.7 387.6 848.8 387.9C849.2 389.2 849.0 540.6 848.6 541.2C848.4 541.5 848.1 542.4 848.1 543.2C848.0 544.1 847.8 544.8 847.5 544.9C847.2 545.0 847.1 545.3 847.3 545.5C847.4 545.7 847.2 546.2 846.8 546.6C846.5 547.0 846.1 547.5 846.1 547.8C845.9 548.8 841.0 553.5 840.4 553.2C840.1 553.0 840.0 553.1 840.2 553.3C840.5 553.8 838.1 555.3 837.3 555.1C837.1 555.0 837.0 555.2 837.2 555.4C837.5 555.9 835.1 557.3 834.3 557.1C834.1 557.0 834.0 557.2 834.2 557.4C834.5 557.9 832.1 559.3 831.3 559.1C831.1 559.0 831.0 559.2 831.2 559.4C831.5 559.9 829.0 561.3 828.2 561.0C828.0 561.0 827.9 561.1 828.1 561.3C828.4 561.6 826.0 563.5 825.4 563.5C825.3 563.5 825.3 525.8 825.4 479.6ZM262.0 562.6C262.0 562.3 261.8 562.0 261.5 562.0C261.0 562.0 256.4 559.0 255.9 558.4C255.8 558.1 255.5 558.0 255.4 558.1C255.2 558.2 254.4 557.7 253.7 557.0C252.9 556.3 252.2 555.9 252.2 556.0C252.1 556.1 251.6 555.8 250.9 555.2C250.3 554.7 249.6 554.2 249.3 554.2C249.1 554.1 248.4 553.6 247.7 553.1C247.0 552.5 246.4 552.1 246.3 552.1C246.2 552.2 245.4 551.7 244.7 551.0C243.9 550.3 243.2 549.9 243.2 550.0C243.1 550.3 236.3 546.0 235.9 545.3C235.7 545.0 235.5 544.9 235.5 545.2C235.5 546.1 232.0 541.3 231.7 540.1C231.6 539.3 231.2 538.4 231.0 537.9C230.3 536.6 229.9 286.4 230.6 280.6C230.8 278.9 231.2 276.9 231.5 276.2C231.8 275.5 231.9 274.8 231.8 274.6C231.7 274.5 231.8 273.7 232.1 272.8C232.3 272.0 232.7 270.6 232.8 269.8C233.0 268.9 233.2 268.1 233.4 268.0C233.6 267.9 233.8 267.2 233.9 266.5C234.0 265.8 234.4 265.1 234.7 264.9C235.0 264.7 235.1 264.5 234.9 264.5C234.6 264.5 234.7 264.0 235.0 263.5C235.3 262.9 235.7 261.9 235.8 261.3C235.9 260.7 236.2 260.2 236.5 260.1C236.8 260.0 236.9 259.7 236.7 259.5C236.6 259.3 236.8 258.8 237.1 258.4C237.5 258.0 237.8 257.4 237.9 257.0C238.0 256.6 238.3 256.2 238.5 256.1C238.8 256.0 238.9 255.7 238.7 255.5C238.6 255.3 238.8 254.7 239.3 254.3C239.7 253.9 240.0 253.4 240.0 253.2C239.9 253.1 240.4 252.4 240.9 251.7C241.5 251.0 242.0 250.3 242.0 250.1C242.0 249.9 242.4 249.3 242.9 248.8C243.4 248.2 243.8 247.6 243.9 247.4C244.3 245.7 255.4 233.9 258.5 231.7C259.5 231.0 261.1 229.8 262.2 229.0C264.6 227.3 269.1 224.8 269.6 224.9C269.8 225.0 270.0 224.8 270.0 224.6C270.0 224.3 271.3 223.4 272.9 222.5C274.5 221.7 277.0 220.2 278.6 219.3C280.2 218.3 281.6 217.7 281.7 217.9C281.9 218.0 282.0 217.9 282.0 217.7C282.0 217.4 283.3 216.4 284.9 215.5C286.5 214.7 289.0 213.2 290.6 212.2C292.2 211.3 293.5 210.7 293.5 210.9C293.5 211.1 293.7 211.0 293.9 210.7C294.5 209.7 304.9 203.7 305.6 203.9C305.8 204.0 306.0 203.8 306.0 203.6C306.0 203.3 307.3 202.4 308.9 201.5C310.5 200.7 313.0 199.2 314.6 198.2C316.2 197.3 317.5 196.7 317.5 196.9C317.5 197.1 317.7 197.0 317.9 196.7C318.5 195.7 328.9 189.7 329.6 189.9C329.8 190.0 330.0 189.8 330.0 189.6C330.0 189.3 331.3 188.4 332.9 187.5C334.5 186.7 337.0 185.2 338.6 184.2C340.2 183.3 341.5 182.7 341.5 182.9C341.5 183.1 341.7 183.0 341.9 182.7C342.5 181.7 352.9 175.7 353.6 175.9C353.8 176.0 354.0 175.8 354.0 175.6C354.0 175.3 355.3 174.4 356.9 173.5C358.5 172.7 361.0 171.2 362.6 170.2C364.2 169.3 365.5 168.7 365.5 168.9C365.5 169.1 365.7 169.0 365.9 168.7C366.5 167.7 376.9 161.7 377.6 161.9C377.8 162.0 378.0 161.8 378.0 161.5C378.0 161.2 379.3 160.3 380.9 159.5C382.5 158.6 385.0 157.2 386.6 156.3C388.2 155.4 389.6 154.7 389.7 154.9C389.9 155.0 390.0 154.9 390.0 154.6C390.0 154.3 391.3 153.3 392.9 152.5C394.5 151.6 397.2 150.1 399.0 149.0C400.8 147.9 403.5 146.3 405.0 145.5C406.5 144.6 409.2 143.1 411.0 142.0C412.8 140.9 415.5 139.3 417.0 138.5C418.5 137.6 421.0 136.2 422.6 135.3C424.2 134.4 425.6 133.7 425.7 133.9C425.9 134.0 426.0 133.9 426.0 133.6C426.0 133.3 427.3 132.3 428.9 131.5C430.5 130.6 433.2 129.1 435.0 128.0C436.8 126.9 439.5 125.3 441.0 124.5C442.5 123.6 445.0 122.2 446.6 121.3C448.2 120.4 449.6 119.7 449.7 119.9C449.9 120.0 450.0 119.9 450.0 119.6C450.0 119.3 451.3 118.3 452.9 117.5C454.5 116.6 457.2 115.1 459.0 114.0C460.8 112.9 463.5 111.3 465.0 110.5C466.5 109.6 469.2 108.1 471.0 107.0C472.8 105.9 475.5 104.3 477.0 103.5C478.5 102.6 481.2 101.1 483.0 100.0C484.8 98.9 487.5 97.3 489.0 96.5C490.5 95.6 493.0 94.2 494.6 93.3C496.2 92.4 497.6 91.7 497.7 91.9C497.9 92.0 498.0 91.9 498.0 91.6C498.0 91.3 499.3 90.3 500.9 89.5C502.5 88.6 505.0 87.2 506.6 86.3C508.2 85.4 509.6 84.7 509.7 84.9C509.9 85.0 510.0 84.9 510.0 84.6C510.0 84.3 511.3 83.3 512.9 82.5C514.5 81.6 517.0 80.2 518.6 79.3C520.2 78.4 521.6 77.7 521.7 77.9C521.9 78.0 522.0 77.9 522.0 77.6C522.0 77.3 523.3 76.3 524.9 75.5C526.5 74.6 529.2 73.1 531.0 72.0C532.8 70.9 535.5 69.3 537.0 68.5C538.5 67.6 541.0 66.2 542.6 65.3C544.2 64.4 545.6 63.7 545.7 63.9C545.9 64.0 546.0 63.9 546.0 63.6C546.0 63.3 547.3 62.3 548.9 61.5C550.5 60.6 553.0 59.2 554.6 58.3C556.2 57.4 557.6 56.7 557.7 56.9C557.9 57.0 558.0 56.9 558.0 56.6C558.0 56.3 559.3 55.3 560.9 54.5C562.5 53.6 565.0 52.2 566.6 51.3C568.2 50.4 569.6 49.7 569.7 49.9C569.9 50.0 570.0 49.9 570.0 49.6C570.0 49.3 571.3 48.3 572.9 47.5C574.5 46.6 577.0 45.2 578.6 44.3C580.2 43.4 581.6 42.7 581.7 42.9C581.9 43.0 582.0 42.9 582.0 42.6C582.0 42.1 587.7 38.8 588.1 39.1C588.2 39.1 588.8 38.9 589.5 38.5C591.6 37.4 596.3 37.0 600.0 37.7C602.1 38.0 608.0 41.0 608.0 41.6C608.0 41.9 608.2 41.9 608.5 41.8C608.7 41.6 609.3 41.8 609.7 42.3C610.1 42.7 610.6 43.0 610.8 43.0C610.9 42.9 611.6 43.3 612.2 43.8C612.8 44.3 613.6 44.8 614.0 44.9C614.4 45.0 614.9 45.3 615.1 45.7C615.3 46.0 615.5 46.0 615.5 45.8C615.5 45.5 615.9 45.7 616.4 46.1C616.9 46.5 617.9 47.1 618.6 47.5C619.4 47.9 620.0 48.4 620.0 48.6C620.0 48.9 620.2 48.9 620.5 48.8C620.7 48.6 621.3 48.8 621.7 49.3C622.1 49.7 622.6 50.0 622.8 50.0C622.9 49.9 623.6 50.3 624.2 50.8C624.8 51.3 625.6 51.8 626.0 51.9C626.4 52.0 626.9 52.3 627.1 52.7C627.3 53.0 627.5 53.0 627.5 52.8C627.5 52.5 627.9 52.7 628.4 53.1C628.9 53.5 629.6 54.0 630.1 54.2C631.3 54.6 631.3 55.7 630.1 55.4C629.6 55.2 628.8 55.4 628.2 55.8C627.7 56.2 627.0 56.5 626.5 56.5C625.7 56.5 620.3 59.3 613.5 63.3C607.1 67.0 604.8 68.2 604.4 68.1C604.2 68.0 604.0 68.2 604.0 68.4C604.0 68.9 597.9 72.3 597.4 72.1C597.2 72.1 597.0 72.2 597.0 72.4C597.0 72.9 590.9 76.3 590.4 76.1C590.2 76.1 590.0 76.2 590.0 76.4C590.0 76.9 583.9 80.3 583.4 80.1C583.2 80.1 583.0 80.2 583.0 80.4C583.0 80.9 576.9 84.3 576.4 84.1C576.2 84.1 576.0 84.2 576.0 84.4C576.0 84.9 569.9 88.3 569.4 88.1C569.2 88.1 569.0 88.2 569.0 88.4C569.0 88.9 562.9 92.3 562.4 92.1C562.2 92.1 562.0 92.2 562.0 92.4C562.0 92.9 555.9 96.3 555.4 96.1C555.2 96.1 555.0 96.2 555.0 96.5C555.0 97.0 549.0 100.3 548.4 100.1C548.2 100.0 548.0 100.2 548.0 100.5C548.0 100.7 546.6 101.7 544.9 102.6C543.2 103.6 540.1 105.3 538.2 106.4C536.2 107.5 534.4 108.3 534.3 108.1C534.1 108.0 534.0 108.1 534.0 108.4C534.0 109.0 528.1 112.3 527.4 112.1C527.2 112.0 527.0 112.2 527.0 112.5C527.0 112.8 525.7 113.7 524.1 114.5C522.5 115.4 519.6 117.0 517.5 118.3C515.4 119.5 512.3 121.3 510.5 122.2C508.7 123.2 505.6 125.0 503.5 126.2C497.2 129.9 494.8 131.2 494.4 131.1C494.2 131.0 494.0 131.2 494.0 131.4C494.0 131.9 487.9 135.3 487.4 135.1C487.2 135.1 487.0 135.2 487.0 135.4C487.0 135.9 480.9 139.3 480.4 139.1C480.2 139.1 480.0 139.2 480.0 139.4C480.0 139.9 473.9 143.3 473.4 143.1C473.2 143.1 473.0 143.2 473.0 143.4C473.0 143.9 466.9 147.3 466.4 147.1C466.2 147.1 466.0 147.2 466.0 147.4C466.0 147.9 459.9 151.3 459.4 151.1C459.2 151.1 459.0 151.2 459.0 151.4C459.0 151.9 452.9 155.3 452.4 155.1C452.2 155.1 452.0 155.2 452.0 155.4C452.0 155.9 446.3 159.1 445.7 159.0C445.5 158.9 445.2 159.1 445.1 159.4C444.8 159.9 443.3 160.8 434.9 165.6C433.0 166.6 429.9 168.4 428.0 169.5C419.6 174.3 417.5 175.4 417.3 175.1C417.1 175.0 417.0 175.1 417.0 175.4C417.0 175.7 415.7 176.7 414.1 177.5C412.5 178.4 409.6 180.0 407.5 181.3C405.4 182.5 402.3 184.3 400.5 185.2C398.7 186.2 395.6 188.0 393.5 189.2C387.2 192.9 384.8 194.2 384.4 194.1C384.2 194.0 384.0 194.2 384.0 194.4C384.0 194.9 377.9 198.3 377.4 198.1C377.2 198.1 377.0 198.2 377.0 198.4C377.0 198.9 370.9 202.3 370.4 202.1C370.2 202.1 370.0 202.2 370.0 202.4C370.0 202.9 363.9 206.3 363.4 206.1C363.2 206.1 363.0 206.2 363.0 206.4C363.0 206.9 356.9 210.3 356.4 210.1C356.2 210.1 356.0 210.2 356.0 210.4C356.0 210.9 349.9 214.3 349.4 214.1C349.2 214.1 349.0 214.2 349.0 214.4C349.0 214.9 342.9 218.3 342.4 218.1C342.2 218.1 342.0 218.2 342.0 218.4C342.0 218.9 335.9 222.3 335.4 222.1C335.2 222.1 335.0 222.2 335.0 222.4C335.0 222.9 328.9 226.3 328.4 226.1C328.2 226.1 328.0 226.2 328.0 226.5C328.0 227.0 322.0 230.3 321.4 230.1C321.2 230.0 321.0 230.2 321.0 230.5C321.0 230.7 319.6 231.7 317.9 232.6C316.2 233.6 313.1 235.3 311.2 236.4C309.2 237.5 307.4 238.3 307.3 238.1C307.1 238.0 307.0 238.1 307.0 238.4C307.0 238.7 305.7 239.7 304.1 240.5C295.2 245.3 288.5 249.6 286.8 251.4C286.3 252.0 285.6 252.3 285.3 252.2C285.0 252.0 284.9 252.0 285.1 252.2C285.3 252.4 284.4 253.5 283.1 254.5C281.7 255.5 280.1 257.1 279.5 258.0C278.8 258.8 277.4 260.6 276.2 262.0C273.5 265.3 272.4 267.0 271.5 268.6C271.1 269.4 270.6 270.0 270.4 270.0C270.1 270.0 270.1 270.2 270.2 270.5C270.4 270.7 270.3 271.1 270.0 271.2C269.5 271.6 267.0 276.7 267.0 277.5C267.0 277.8 266.8 278.0 266.5 278.0C266.2 278.0 266.1 278.2 266.2 278.5C266.4 278.7 266.2 279.2 265.9 279.6C265.5 280.0 265.2 280.8 265.1 281.5C265.0 282.2 264.8 282.9 264.6 283.0C264.4 283.1 264.2 283.8 264.1 284.5C264.0 285.2 263.7 286.0 263.5 286.2C263.3 286.5 263.1 287.4 263.1 288.2C263.0 289.0 262.8 289.9 262.5 290.3C262.2 290.7 262.0 291.1 262.2 291.4C262.3 291.6 262.1 293.2 261.7 295.0C260.6 300.2 260.7 556.2 261.8 560.0C262.2 561.4 262.4 562.7 262.3 562.9C262.1 563.0 262.0 562.9 262.0 562.6ZM266.2 452.2C266.2 397.0 266.3 374.3 266.4 401.8C266.4 429.4 266.4 474.6 266.4 502.3C266.3 530.1 266.2 507.5 266.2 452.2ZM310.7 449.0C308.0 447.9 308.0 448.3 308.0 418.7C308.0 391.3 308.0 391.3 309.3 389.7C310.0 388.8 311.0 388.0 311.4 388.0C312.4 388.0 316.6 386.0 317.9 384.9C318.4 384.5 320.3 383.4 322.2 382.5C324.2 381.5 326.5 380.2 327.5 379.6C328.4 379.0 330.6 377.8 332.3 377.0C334.1 376.1 335.6 375.3 335.7 375.0C335.9 374.8 337.9 373.6 340.2 372.5C342.6 371.4 344.6 370.2 344.8 370.0C345.1 369.4 352.3 366.0 353.1 366.0C353.5 366.0 354.3 366.5 355.0 367.0C356.2 367.9 356.2 367.9 356.4 396.2C356.5 428.1 356.8 426.0 352.3 427.5C351.3 427.8 349.6 428.7 348.6 429.3C347.6 430.0 345.4 431.2 343.7 432.0C341.9 432.9 340.4 433.7 340.3 434.0C340.1 434.2 338.3 435.3 336.1 436.3C334.0 437.3 331.9 438.5 331.5 438.8C331.1 439.1 329.0 440.3 326.9 441.4C324.7 442.5 322.6 443.7 322.2 444.0C321.6 444.5 312.0 449.6 311.8 449.5C311.8 449.5 311.3 449.2 310.7 449.0ZM384.5 437.9C380.7 434.7 380.8 426.0 384.6 419.8C385.1 418.9 385.7 417.8 385.9 417.2C386.5 416.0 392.8 410.0 393.6 410.0C393.8 410.0 395.1 409.3 396.2 408.5C397.4 407.7 398.6 407.0 398.8 407.0C398.9 407.0 400.1 406.3 401.2 405.5C402.4 404.7 403.6 404.0 403.8 404.0C403.9 404.0 405.1 403.3 406.2 402.5C407.4 401.7 408.6 401.0 408.8 401.0C408.9 401.0 409.7 400.6 410.4 400.1C411.7 399.2 412.5 398.7 417.4 395.9C418.4 395.4 419.5 394.7 419.8 394.5C420.0 394.3 421.1 393.6 422.1 393.1C427.0 390.3 427.8 389.8 429.1 388.9C429.8 388.4 430.6 388.0 430.7 388.0C430.9 388.0 432.1 387.3 433.2 386.5C434.4 385.7 435.6 385.0 435.8 385.0C435.9 385.0 437.1 384.3 438.2 383.5C439.4 382.7 440.6 382.0 440.8 382.0C440.9 382.0 441.7 381.6 442.4 381.1C443.2 380.5 444.6 379.7 445.6 379.1C449.4 377.0 449.8 376.7 450.0 376.5C450.1 376.4 450.9 375.9 451.8 375.5C452.6 375.1 454.2 374.2 455.3 373.4C456.5 372.6 457.6 372.0 457.8 372.0C457.9 372.0 459.1 371.3 460.2 370.5C461.4 369.7 462.6 369.0 462.8 369.0C462.9 369.0 464.1 368.3 465.2 367.5C466.4 366.7 467.6 366.0 467.8 366.0C467.9 366.0 468.7 365.6 469.4 365.1C470.2 364.5 471.6 363.7 472.6 363.1C476.4 361.0 476.8 360.7 477.0 360.5C477.1 360.4 477.7 360.0 478.2 359.7C480.6 358.4 481.8 357.7 482.0 357.5C482.1 357.4 482.9 356.9 483.8 356.5C484.6 356.1 486.2 355.2 487.3 354.4C488.5 353.6 489.6 353.0 489.7 353.0C489.9 353.0 491.1 352.3 492.2 351.5C493.4 350.7 494.6 350.0 494.8 350.0C494.9 350.0 496.1 349.3 497.2 348.5C498.4 347.7 499.6 347.0 499.8 347.0C499.9 347.0 500.7 346.6 501.4 346.1C502.2 345.5 503.6 344.7 504.6 344.1C508.4 342.0 508.8 341.7 509.0 341.5C509.1 341.4 509.9 340.9 510.8 340.5C511.6 340.1 513.2 339.2 514.3 338.4C515.5 337.6 516.6 337.0 516.8 337.0C516.9 337.0 518.1 336.3 519.2 335.5C520.4 334.7 521.6 334.0 521.8 334.0C521.9 334.0 523.1 333.3 524.2 332.5C525.4 331.7 526.6 331.0 526.8 331.0C526.9 331.0 527.7 330.6 528.4 330.1C529.2 329.5 530.6 328.6 531.6 328.1C532.7 327.5 534.3 326.5 535.4 325.9C536.4 325.4 537.8 324.5 538.6 323.9C539.3 323.4 540.2 323.0 540.5 323.0C540.8 323.0 541.0 322.8 541.0 322.6C541.0 322.4 541.7 321.9 542.6 321.5C543.5 321.2 545.2 320.2 546.3 319.4C547.5 318.6 548.6 318.0 548.8 318.0C548.9 318.0 550.1 317.3 551.4 316.4C555.6 313.5 563.0 314.8 563.0 318.4C563.0 318.7 563.3 319.4 563.6 320.0C564.2 321.0 563.4 328.7 562.5 329.8C562.3 330.0 561.8 331.1 561.5 332.2C560.3 335.8 555.2 341.7 551.6 343.6C550.9 343.9 550.1 344.4 550.0 344.5C549.9 344.6 549.2 345.1 548.6 345.4C547.9 345.8 546.6 346.5 545.7 347.0C544.8 347.6 543.2 348.5 542.1 349.1C541.1 349.6 539.7 350.5 538.9 351.1C538.2 351.6 537.4 352.0 537.3 352.0C537.1 352.0 535.9 352.7 534.8 353.5C533.6 354.3 532.4 355.0 532.2 355.0C532.1 355.0 530.9 355.7 529.8 356.5C528.6 357.3 527.4 358.0 527.2 358.0C527.1 358.0 526.3 358.4 525.6 358.9C524.8 359.5 523.4 360.4 522.4 360.9C521.3 361.5 519.7 362.4 518.8 363.0C517.8 363.6 516.2 364.5 515.1 365.1C514.1 365.6 512.7 366.5 511.9 367.1C511.2 367.6 510.4 368.0 510.3 368.0C510.1 368.0 508.9 368.7 507.7 369.5C506.6 370.3 505.4 371.0 505.2 371.0C505.1 371.0 503.9 371.7 502.8 372.5C501.6 373.3 500.4 374.0 500.2 374.0C500.1 374.0 499.3 374.4 498.6 374.9C497.3 375.8 496.5 376.3 491.6 379.1C490.6 379.6 489.5 380.3 489.2 380.5C489.0 380.7 487.9 381.4 486.9 381.9C482.0 384.7 481.2 385.2 479.9 386.1C479.2 386.6 478.4 387.0 478.3 387.0C478.1 387.0 476.9 387.7 475.8 388.5C474.6 389.3 473.4 390.0 473.2 390.0C473.1 390.0 471.9 390.7 470.8 391.5C469.6 392.3 468.4 393.0 468.2 393.0C468.1 393.0 467.3 393.4 466.6 393.9C465.3 394.8 464.5 395.3 459.6 398.1C458.6 398.6 457.5 399.3 457.2 399.5C457.0 399.7 455.9 400.4 454.9 400.9C450.0 403.7 449.2 404.2 447.9 405.1C447.2 405.6 446.4 406.0 446.3 406.0C446.1 406.0 444.9 406.7 443.8 407.5C442.6 408.3 441.4 409.0 441.2 409.0C441.1 409.0 439.9 409.7 438.8 410.5C437.6 411.3 436.4 412.0 436.2 412.0C436.1 412.0 435.3 412.4 434.6 412.9C433.8 413.5 432.4 414.3 431.4 414.9C427.6 417.0 427.2 417.3 427.0 417.5C426.9 417.6 426.1 418.1 425.2 418.5C424.4 418.9 422.8 419.8 421.7 420.6C420.5 421.4 419.4 422.0 419.2 422.0C419.1 422.0 417.9 422.7 416.8 423.5C415.6 424.3 414.4 425.0 414.2 425.0C414.1 425.0 412.9 425.7 411.8 426.5C410.6 427.3 409.4 428.0 409.2 428.0C409.1 428.0 408.3 428.4 407.6 428.9C406.8 429.5 405.4 430.4 404.4 430.9C403.3 431.5 401.7 432.5 400.6 433.1C399.6 433.6 398.2 434.5 397.4 435.1C396.7 435.6 395.9 436.0 395.6 436.0C395.3 436.0 395.0 436.2 394.9 436.4C393.9 438.7 386.6 439.7 384.5 437.9ZM712.2 400.5C712.2 388.8 712.3 384.0 712.4 389.9C712.5 395.7 712.5 405.3 712.4 411.1C712.3 417.0 712.2 412.2 712.2 400.5ZM579.2 336.0C579.2 293.5 579.3 276.1 579.4 297.4C579.4 318.6 579.4 353.4 579.4 374.6C579.3 395.9 579.2 378.5 579.2 336.0ZM573.7 335.0C573.7 294.2 573.8 277.5 573.9 297.9C573.9 318.3 573.9 351.7 573.9 372.1C573.8 392.5 573.7 375.8 573.7 335.0ZM675.7 380.5C675.7 367.7 675.8 362.5 675.9 368.9C676.0 375.3 676.0 385.7 675.9 392.1C675.8 398.5 675.7 393.3 675.7 380.5ZM383.8 367.0C378.4 361.6 382.7 348.6 392.4 340.9C393.0 340.4 393.6 340.0 393.8 340.0C394.0 340.0 394.7 339.6 395.4 339.1C396.2 338.5 397.6 337.6 398.6 337.1C399.7 336.5 401.3 335.6 402.2 335.0C403.2 334.4 404.8 333.5 405.9 332.9C406.9 332.4 408.3 331.5 409.1 330.9C409.8 330.4 410.6 330.0 410.8 330.0C410.9 330.0 411.7 329.6 412.4 329.1C413.2 328.5 414.6 327.6 415.6 327.1C416.7 326.5 418.3 325.6 419.2 325.0C420.2 324.4 421.8 323.5 422.9 322.9C423.9 322.4 425.3 321.5 426.1 320.9C426.8 320.4 427.6 320.0 427.7 320.0C427.9 320.0 429.1 319.3 430.2 318.5C431.4 317.7 432.6 317.0 432.8 317.0C432.9 317.0 433.7 316.6 434.4 316.1C435.2 315.5 436.6 314.7 437.6 314.1C441.4 312.0 441.8 311.7 442.0 311.5C442.1 311.4 442.9 310.9 443.8 310.5C444.6 310.1 446.2 309.2 447.3 308.4C448.5 307.6 449.6 307.0 449.8 307.0C449.9 307.0 450.7 306.6 451.4 306.1C452.2 305.5 453.6 304.7 454.6 304.1C458.4 302.0 458.8 301.7 459.0 301.5C459.1 301.4 459.9 300.9 460.8 300.5C461.6 300.1 463.2 299.2 464.3 298.4C465.5 297.6 466.6 297.0 466.8 297.0C466.9 297.0 468.1 296.3 469.2 295.5C470.4 294.7 471.6 294.0 471.8 294.0C471.9 294.0 472.7 293.6 473.4 293.1C474.2 292.5 475.6 291.7 476.6 291.1C480.4 289.0 480.8 288.7 481.0 288.5C481.1 288.4 481.9 287.9 482.8 287.5C483.6 287.1 485.2 286.2 486.3 285.4C487.5 284.6 488.6 284.0 488.8 284.0C488.9 284.0 489.7 283.6 490.4 283.1C491.2 282.5 492.6 281.6 493.6 281.1C494.7 280.5 496.3 279.6 497.2 279.0C498.2 278.4 499.8 277.5 500.9 276.9C501.9 276.4 503.3 275.5 504.1 274.9C504.8 274.4 505.6 274.0 505.7 274.0C505.9 274.0 507.1 273.3 508.2 272.5C509.4 271.7 510.6 271.0 510.8 271.0C510.9 271.0 511.7 270.6 512.4 270.1C513.2 269.5 514.6 268.7 515.6 268.1C519.4 266.0 519.8 265.7 520.0 265.5C520.1 265.4 520.9 264.9 521.8 264.5C522.6 264.1 524.2 263.2 525.3 262.4C526.5 261.6 527.6 261.0 527.8 261.0C527.9 261.0 528.7 260.6 529.4 260.1C530.2 259.5 531.6 258.7 532.6 258.1C536.4 256.0 536.8 255.7 537.0 255.5C537.1 255.4 537.8 254.9 538.4 254.6C539.1 254.2 540.4 253.5 541.3 253.0C542.2 252.4 543.8 251.5 544.9 250.9C545.9 250.4 547.3 249.5 548.1 248.9C548.8 248.4 549.6 248.0 549.8 248.0C549.9 248.0 550.7 247.6 551.4 247.1C552.2 246.5 553.6 245.7 554.6 245.1C558.4 243.0 558.8 242.7 559.0 242.5C559.1 242.4 559.9 241.9 560.8 241.5C561.6 241.1 563.2 240.2 564.3 239.4C565.5 238.6 566.6 238.0 566.8 238.0C566.9 238.0 567.7 237.6 568.4 237.1C569.7 236.2 570.5 235.7 575.4 232.9C576.4 232.4 577.5 231.7 577.8 231.5C578.0 231.3 579.1 230.6 580.1 230.1C581.2 229.5 582.8 228.5 583.8 228.0C585.9 226.8 589.2 226.7 591.4 227.8C593.0 228.6 595.3 232.6 594.8 233.8C594.6 234.2 594.9 234.5 595.4 234.5C595.9 234.5 595.7 234.8 594.7 235.4C593.8 235.9 591.9 236.9 590.4 237.7C589.0 238.5 587.6 239.2 587.4 239.1C587.2 239.0 587.0 239.2 587.0 239.5C587.0 240.0 583.5 242.0 583.0 241.8C582.8 241.8 582.1 242.4 581.3 243.1C580.5 243.8 579.6 244.3 579.3 244.1C579.1 244.0 579.0 244.0 579.1 244.3C579.4 244.9 577.7 246.5 577.2 246.1C577.0 245.9 577.0 246.0 577.1 246.3C577.3 246.6 576.9 247.4 576.2 248.2C575.5 248.9 575.1 249.5 575.2 249.5C575.3 249.5 575.0 251.1 574.4 253.1C573.9 255.1 573.5 257.6 573.5 258.8C573.5 261.1 572.6 262.0 567.4 264.9C566.4 265.5 565.1 266.2 564.4 266.6C563.8 266.9 563.1 267.4 563.0 267.5C562.9 267.6 562.1 268.1 561.2 268.5C560.4 268.9 558.8 269.8 557.7 270.6C556.5 271.4 555.4 272.0 555.2 272.0C555.1 272.0 553.9 272.7 552.8 273.5C551.6 274.3 550.4 275.0 550.2 275.0C550.1 275.0 549.3 275.4 548.6 275.9C547.8 276.5 546.4 277.4 545.4 277.9C544.3 278.5 542.7 279.4 541.8 280.0C540.8 280.6 539.2 281.5 538.1 282.1C537.1 282.6 535.7 283.5 534.9 284.1C534.2 284.6 533.4 285.0 533.2 285.0C533.1 285.0 532.3 285.4 531.6 285.9C530.8 286.5 529.4 287.3 528.4 287.9C524.6 290.0 524.2 290.3 524.0 290.5C523.9 290.6 523.1 291.1 522.2 291.5C521.4 291.9 519.8 292.8 518.7 293.6C517.5 294.4 516.4 295.0 516.2 295.0C516.1 295.0 514.9 295.7 513.8 296.5C512.6 297.3 511.4 298.0 511.2 298.0C511.1 298.0 510.3 298.4 509.6 298.9C508.8 299.5 507.4 300.3 506.4 300.9C502.6 303.0 502.2 303.3 502.0 303.5C501.9 303.6 501.1 304.1 500.2 304.5C499.4 304.9 497.8 305.8 496.7 306.6C495.5 307.4 494.4 308.0 494.2 308.0C494.1 308.0 492.9 308.7 491.7 309.5C490.6 310.3 489.4 311.0 489.2 311.0C489.1 311.0 488.3 311.4 487.6 311.9C486.8 312.5 485.4 313.3 484.4 313.9C480.6 316.0 480.2 316.3 480.0 316.5C479.9 316.6 479.1 317.1 478.2 317.5C477.4 317.9 475.8 318.8 474.7 319.6C473.5 320.4 472.4 321.0 472.2 321.0C472.1 321.0 471.3 321.4 470.6 321.9C469.3 322.8 468.5 323.3 463.6 326.1C462.6 326.6 461.5 327.3 461.2 327.5C461.0 327.7 459.9 328.4 458.9 328.9C454.0 331.7 453.2 332.2 451.9 333.1C451.2 333.6 450.4 334.0 450.2 334.0C450.1 334.0 449.3 334.4 448.6 334.9C447.8 335.5 446.4 336.4 445.4 336.9C444.3 337.5 442.7 338.4 441.8 339.0C440.8 339.6 439.2 340.5 438.1 341.1C437.1 341.6 435.7 342.5 434.9 343.1C434.2 343.6 433.4 344.0 433.3 344.0C433.1 344.0 431.9 344.7 430.8 345.5C429.6 346.3 428.4 347.0 428.2 347.0C428.1 347.0 427.3 347.4 426.6 347.9C425.8 348.5 424.4 349.4 423.4 349.9C422.3 350.5 420.7 351.4 419.8 352.0C418.8 352.6 417.2 353.5 416.1 354.1C415.1 354.6 413.7 355.5 412.9 356.1C412.2 356.6 411.4 357.0 411.2 357.0C411.1 357.0 410.3 357.4 409.6 357.9C408.8 358.5 407.4 359.3 406.4 359.9C402.6 362.0 402.2 362.3 402.0 362.5C401.9 362.6 401.2 363.1 400.6 363.4C399.9 363.8 398.6 364.6 397.6 365.1C389.2 369.9 386.9 370.2 383.8 367.0ZM297.9 301.2C297.4 301.0 297.0 300.7 297.0 300.4C297.0 300.2 296.8 300.1 296.6 300.2C296.3 300.3 295.5 299.8 294.7 299.0C294.0 298.2 293.5 297.5 293.8 297.5C294.0 297.5 293.9 297.3 293.4 297.0C291.3 295.7 290.9 286.6 292.9 282.7C296.2 276.3 304.3 274.4 309.1 278.9C309.9 279.6 310.4 280.3 310.2 280.5C310.1 280.7 310.3 281.0 310.8 281.2C311.2 281.3 311.5 282.0 311.5 282.7C311.5 283.4 311.8 284.1 312.1 284.3C313.1 284.9 312.3 293.3 311.1 295.0C310.5 295.8 310.0 296.7 310.0 296.9C310.0 299.6 302.3 302.3 297.9 301.2ZM340.2 278.7C339.7 278.6 338.7 278.4 338.1 278.2C330.8 276.7 329.0 262.4 335.3 256.4C339.1 252.9 345.7 252.5 348.1 255.7C348.2 255.9 348.6 256.0 348.8 255.9C349.1 255.8 349.9 257.1 350.8 258.8C355.3 267.9 348.8 280.4 340.2 278.7ZM378.2 255.7C374.2 254.8 370.3 247.3 371.2 242.4C371.4 241.5 371.6 240.3 371.7 239.7C372.9 233.3 380.2 228.8 385.6 231.2C387.8 232.1 391.0 235.4 391.3 237.0C391.4 237.7 391.7 238.6 392.0 239.0C393.1 241.2 391.0 251.0 389.4 251.0C389.2 251.0 389.1 251.2 389.2 251.4C390.4 253.3 382.0 256.5 378.2 255.7ZM650.0 245.9C649.4 245.5 649.4 245.4 650.1 245.7C651.0 246.0 651.0 242.9 651.0 186.5C651.0 141.6 650.9 127.0 650.4 127.3C650.1 127.5 650.0 127.4 650.2 127.1C650.4 126.8 650.8 126.5 651.0 126.5C651.3 126.5 651.5 149.3 651.5 186.5C651.5 219.5 651.3 246.5 651.1 246.5C650.9 246.5 650.4 246.2 650.0 245.9Z"/><path fill="#fff" fill-rule="evenodd" d="M550.0 691.6C550.0 691.4 545.4 691.2 539.9 691.1C518.0 691.1 510.2 690.9 510.0 690.5C509.8 690.2 509.0 690.2 508.0 690.5C505.1 691.3 490.5 690.5 485.4 689.2C484.7 689.0 484.0 689.1 483.8 689.5C483.3 690.3 482.0 690.1 482.0 689.2C482.0 688.8 481.6 688.5 481.0 688.5C480.4 688.5 480.0 688.7 480.0 689.0C480.0 689.8 478.2 689.6 477.3 688.7C476.6 688.1 476.3 688.0 475.9 688.4C475.1 689.2 469.2 689.2 468.8 688.4C468.6 687.9 468.5 687.9 468.1 688.4C467.8 688.9 467.0 689.0 465.4 688.8C464.2 688.6 462.1 688.3 460.6 688.2C458.8 688.0 458.0 687.7 458.0 687.2C458.0 686.8 457.6 686.5 457.0 686.5C456.4 686.5 456.0 686.8 456.0 687.2C456.0 688.1 454.2 688.3 453.9 687.5C453.8 687.3 451.5 687.0 448.8 686.8C442.2 686.5 438.9 686.1 438.3 685.5C438.0 685.2 436.7 685.0 435.3 685.0C433.4 685.0 433.0 684.9 433.2 684.2C433.4 683.8 433.6 683.2 433.8 682.8C434.0 682.3 433.9 682.0 433.6 682.0C433.1 682.0 432.2 683.9 432.4 684.6C432.5 684.8 431.4 684.9 430.1 684.8C428.8 684.7 427.4 684.6 426.9 684.6C426.4 684.5 426.0 684.2 426.0 683.8C426.0 683.3 425.8 683.0 425.5 683.0C425.2 683.0 425.0 683.2 425.0 683.5C425.0 684.1 422.6 684.2 422.4 683.5C422.3 683.3 420.6 682.9 418.5 682.8C412.8 682.3 410.3 681.9 410.0 681.4C409.8 681.2 408.4 681.0 406.9 680.9C405.1 680.9 403.8 680.6 403.5 680.2C403.1 679.8 402.7 679.6 402.4 679.8C402.2 679.9 402.0 679.8 402.0 679.5C402.0 679.2 401.1 679.0 400.0 679.0C399.0 679.0 398.0 678.8 397.9 678.5C397.8 678.2 397.2 678.2 396.1 678.5C394.6 678.9 394.4 678.8 394.1 678.0C394.0 677.3 393.2 677.0 390.7 676.7C388.7 676.5 387.3 676.1 387.1 675.7C386.9 675.3 385.9 674.9 384.9 674.8C383.7 674.8 382.5 674.2 381.5 673.4C380.7 672.6 379.8 672.0 379.5 672.0C378.7 672.0 377.0 670.4 377.0 669.6C377.0 669.2 376.8 669.1 376.5 669.2C375.4 669.9 376.0 666.4 377.1 665.4C378.8 664.0 381.7 662.8 381.9 663.4C382.0 663.8 382.4 664.0 382.8 664.0C383.3 664.0 383.5 663.7 383.3 663.1C383.0 662.2 384.7 660.7 385.5 661.2C385.7 661.4 386.3 661.1 386.7 660.7C387.2 660.3 387.8 660.0 388.2 660.2C388.6 660.3 389.1 660.2 389.3 660.0C390.1 659.2 392.7 659.0 393.1 659.6C393.4 660.1 393.6 660.1 393.8 659.7C394.4 658.2 395.4 657.5 397.5 657.2C398.7 657.1 400.1 656.7 400.5 656.5C400.9 656.3 402.0 656.2 403.0 656.2C404.0 656.3 404.9 656.2 405.0 655.9C405.2 655.7 406.6 655.4 408.2 655.3C409.8 655.1 411.9 654.7 412.8 654.3C413.7 653.8 415.9 653.3 417.6 653.2C419.3 653.1 421.9 652.7 423.2 652.4C425.1 652.0 425.7 652.0 425.9 652.4C426.2 653.2 427.0 653.1 427.0 652.3C427.0 651.3 427.7 651.1 432.8 651.0C435.2 651.0 438.2 650.6 439.4 650.2C441.3 649.6 446.6 649.0 450.9 648.9C451.5 648.9 452.3 649.3 452.7 649.7C453.2 650.5 453.4 650.5 454.2 649.6C454.9 648.8 455.5 648.6 456.5 648.8C457.3 649.0 458.0 648.9 458.2 648.6C458.4 648.2 459.6 648.0 460.9 648.0C462.2 648.0 464.0 647.8 465.0 647.5C467.3 646.8 480.7 646.8 480.9 647.5C481.2 648.3 482.0 648.1 482.0 647.2C482.0 646.6 482.4 646.5 484.0 646.8C485.1 646.9 486.0 646.9 486.0 646.7C486.0 646.4 487.3 646.2 488.8 646.3C490.4 646.3 492.9 646.1 494.5 645.9C497.5 645.4 515.4 645.0 516.4 645.4C517.1 645.6 517.2 647.0 516.5 647.0C516.2 647.0 516.0 647.2 516.0 647.5C516.0 647.8 516.5 648.0 517.1 648.0C517.9 648.0 518.1 647.8 517.9 646.8C517.6 645.4 520.9 644.3 524.1 644.8C525.0 644.9 537.9 645.1 552.8 645.2C584.7 645.4 591.7 645.8 592.5 647.1C592.8 647.5 593.1 647.5 593.6 647.1C594.0 646.9 595.6 646.7 597.2 646.8C598.9 646.8 603.0 647.0 606.2 647.0C609.5 647.0 613.0 647.3 614.0 647.5C615.0 647.7 617.5 648.0 619.7 648.2C622.2 648.4 623.9 648.7 624.5 649.2C625.6 650.2 626.0 650.2 626.0 649.2C626.0 648.6 626.2 648.6 627.8 649.2C628.7 649.6 629.5 649.7 629.5 649.5C629.5 648.8 636.0 649.3 638.5 650.2C639.9 650.6 642.7 651.0 645.6 651.1C648.9 651.1 650.7 651.4 651.1 651.8C651.4 652.3 652.3 652.4 653.8 652.2C655.3 652.0 656.0 652.0 656.0 652.4C656.0 652.7 656.8 653.0 657.8 653.0C658.8 653.0 660.0 653.2 660.6 653.6C661.4 654.0 661.7 653.9 662.0 653.4C662.4 652.9 662.7 652.9 663.7 653.5C664.4 653.8 665.6 654.1 666.3 654.1C667.1 654.1 667.9 654.3 668.0 654.6C668.2 654.8 669.5 655.1 670.9 655.1C672.3 655.1 673.5 655.4 673.5 655.6C673.5 655.8 674.4 656.0 675.6 656.0C676.7 656.0 678.4 656.2 679.2 656.5C680.1 656.7 681.4 657.1 682.1 657.2C682.8 657.4 683.7 657.8 684.1 658.2C684.5 658.6 685.8 659.0 687.0 659.2C690.3 659.6 692.0 660.1 692.0 660.6C692.0 660.8 692.5 661.0 693.2 661.0C693.9 661.0 694.6 661.2 694.8 661.5C694.9 661.8 695.5 662.0 696.0 662.0C696.6 662.0 697.0 662.2 697.0 662.5C697.0 662.8 697.4 663.0 697.8 663.0C698.3 663.0 698.5 663.3 698.3 663.9C698.0 664.6 698.3 664.8 699.7 664.9C702.0 664.9 703.0 665.9 702.8 668.2C702.7 670.2 701.8 671.5 701.3 670.5C700.8 669.7 700.0 669.9 700.0 670.8C700.0 671.8 698.8 673.0 697.8 673.0C697.4 673.0 697.0 673.2 697.0 673.5C697.0 674.0 695.3 674.6 693.3 674.8C692.5 674.8 691.7 675.1 691.6 675.4C691.4 675.7 690.6 676.1 689.7 676.3C688.9 676.5 687.2 677.2 685.9 677.8C684.0 678.7 683.1 678.8 681.9 678.5C680.8 678.2 680.2 678.2 679.7 678.7C678.7 679.7 676.3 680.4 672.5 680.7C670.8 680.9 668.7 681.4 667.9 681.8C667.1 682.2 666.2 682.5 665.9 682.4C665.2 682.3 664.7 682.4 656.0 683.8C647.9 685.2 647.0 685.3 645.9 684.8C645.5 684.6 644.8 684.8 644.4 685.2C643.4 686.2 640.2 686.3 639.8 685.4C639.6 684.9 639.5 684.9 639.2 685.3C638.0 686.8 634.7 687.3 626.4 687.1C624.6 687.1 623.5 687.3 623.5 687.6C623.5 687.9 622.8 688.0 621.9 687.9C621.0 687.8 618.7 688.0 616.8 688.3C614.8 688.7 611.8 689.0 610.0 689.0C600.0 688.9 596.0 689.0 596.0 689.5C596.0 690.1 594.2 690.2 593.9 689.6C593.6 688.7 591.0 688.4 590.7 689.3C590.3 690.1 583.0 690.3 583.0 689.4C583.0 689.2 582.8 689.0 582.4 689.0C582.1 689.0 582.0 689.3 582.2 689.7C582.6 690.8 569.9 691.4 553.6 691.1C552.7 691.1 552.0 691.3 552.0 691.5C552.0 691.8 551.5 692.0 551.0 692.0C550.5 692.0 550.0 691.8 550.0 691.6ZM526.0 687.5C526.0 686.3 525.8 686.0 525.0 686.0C524.3 686.0 524.0 685.7 524.0 685.0C524.0 684.3 523.7 684.0 523.0 684.0C522.3 684.0 522.0 684.3 522.0 685.0C522.0 685.7 521.7 686.0 521.0 686.0C519.7 686.0 519.8 687.7 521.1 687.9C521.7 688.0 522.0 687.8 522.0 687.0C522.0 686.3 522.3 686.0 523.0 686.0C523.8 686.0 524.0 686.3 524.0 687.5C524.0 688.7 524.2 689.0 525.0 689.0C525.8 689.0 526.0 688.7 526.0 687.5ZM610.2 687.4C610.4 686.9 610.6 686.9 611.0 687.5C611.4 688.1 611.6 688.1 611.8 687.6C612.0 687.3 612.5 687.0 613.0 687.0C613.6 687.0 614.0 686.8 614.0 686.5C614.0 686.2 612.9 686.0 611.5 686.0C609.3 686.0 609.0 686.1 609.0 687.0C609.0 688.1 609.8 688.4 610.2 687.4ZM502.0 685.0C502.0 683.8 501.7 683.7 500.7 684.7C499.7 685.7 499.8 686.0 501.0 686.0C501.7 686.0 502.0 685.7 502.0 685.0ZM514.0 685.0C514.0 684.2 513.7 684.0 512.5 684.0C511.3 684.0 511.0 684.2 511.0 685.0C511.0 685.8 511.3 686.0 512.5 686.0C513.7 686.0 514.0 685.8 514.0 685.0ZM596.0 685.0C596.0 684.3 596.3 684.0 597.0 684.0C597.7 684.0 598.0 683.7 598.0 683.0C598.0 682.2 597.7 682.0 596.0 682.0C594.0 682.0 594.0 682.0 594.0 684.0C594.0 685.7 594.2 686.0 595.0 686.0C595.7 686.0 596.0 685.7 596.0 685.0ZM604.0 685.0C604.0 683.8 603.7 683.7 602.7 684.7C601.7 685.7 601.8 686.0 603.0 686.0C603.7 686.0 604.0 685.7 604.0 685.0ZM444.0 684.4C444.0 684.2 443.6 684.0 443.0 684.0C442.3 684.0 442.0 683.7 442.0 683.0C442.0 682.5 441.8 682.0 441.5 682.0C440.8 682.0 440.9 683.4 441.6 684.2C442.3 684.9 444.0 685.1 444.0 684.4ZM447.3 684.3C448.5 683.1 448.2 682.0 446.7 682.0C445.7 682.0 445.5 682.2 445.7 682.8C445.9 683.2 446.0 683.9 446.0 684.3C446.0 685.2 446.4 685.2 447.3 684.3ZM507.8 683.0C507.8 682.6 507.4 682.2 506.9 682.1C506.3 682.0 506.0 682.2 506.0 683.0C506.0 683.8 506.3 684.0 506.9 683.9C507.4 683.8 507.8 683.4 507.8 683.0ZM520.0 683.0C520.0 682.3 519.7 682.0 519.0 682.0C518.3 682.0 518.0 681.7 518.0 681.0C518.0 680.3 517.7 680.0 517.0 680.0C516.3 680.0 516.0 680.3 516.0 681.0C516.0 681.6 516.3 682.0 516.9 682.0C517.4 682.0 518.1 682.5 518.5 683.0C518.9 683.5 519.4 684.0 519.6 684.0C519.8 684.0 520.0 683.5 520.0 683.0ZM428.0 678.9C428.0 678.3 427.6 678.0 427.0 678.0C426.3 678.0 426.0 678.3 426.0 679.0C426.0 679.6 426.3 679.9 427.0 679.9C427.6 679.8 428.0 679.4 428.0 678.9ZM634.0 679.0C634.0 678.3 633.7 678.0 633.0 678.0C632.3 678.0 632.0 678.3 632.0 679.0C632.0 679.7 632.3 680.0 633.0 680.0C633.7 680.0 634.0 679.7 634.0 679.0ZM638.0 679.0C638.0 678.3 637.7 678.0 637.0 678.0C636.3 678.0 636.0 678.3 636.0 679.0C636.0 679.7 636.3 680.0 637.0 680.0C637.7 680.0 638.0 679.7 638.0 679.0ZM432.0 675.0C432.0 674.3 431.7 674.0 431.0 674.0C430.3 674.0 430.0 674.3 430.0 675.0C430.0 675.7 430.3 676.0 431.0 676.0C431.7 676.0 432.0 675.7 432.0 675.0ZM448.0 675.0C448.0 674.3 447.7 674.0 447.0 674.0C446.3 674.0 446.0 673.7 446.0 673.0C446.0 672.3 445.7 672.0 445.0 672.0C444.3 672.0 444.0 672.3 444.0 673.0C444.0 673.6 444.3 674.0 444.9 674.0C445.4 674.0 446.1 674.5 446.5 675.0C446.9 675.5 447.4 676.0 447.6 676.0C447.8 676.0 448.0 675.5 448.0 675.0ZM632.0 675.0C632.0 674.3 631.7 674.0 631.0 674.0C630.3 674.0 630.0 674.3 630.0 675.0C630.0 675.7 630.3 676.0 631.0 676.0C631.7 676.0 632.0 675.7 632.0 675.0ZM676.0 673.0C676.0 670.3 675.9 670.0 675.0 670.0C674.3 670.0 674.0 669.7 674.0 669.0C674.0 668.3 673.7 668.0 673.0 668.0C672.3 668.0 672.0 668.3 672.0 669.0C672.0 669.7 671.7 670.0 671.0 670.0C670.5 670.0 670.0 670.2 670.0 670.5C670.0 670.8 670.5 671.0 671.0 671.0C671.5 671.0 672.0 670.8 672.0 670.5C672.0 670.2 672.5 670.0 673.0 670.0C673.9 670.0 674.0 670.3 674.0 673.0C674.0 675.7 674.1 676.0 675.0 676.0C675.9 676.0 676.0 675.7 676.0 673.0ZM382.0 671.0C382.0 670.7 381.6 670.5 381.0 670.5C379.9 670.5 379.6 671.3 380.6 671.6C381.4 671.9 382.0 671.6 382.0 671.0ZM390.0 670.0C390.0 668.3 389.8 668.0 389.0 668.0C388.2 668.0 388.0 668.3 388.0 670.0C388.0 671.7 388.2 672.0 389.0 672.0C389.8 672.0 390.0 671.7 390.0 670.0ZM666.0 667.0C666.0 666.3 666.3 666.0 667.0 666.0C667.7 666.0 668.0 665.7 668.0 665.0C668.0 664.2 667.7 664.0 666.0 664.0C664.0 664.0 664.0 664.0 664.0 666.0C664.0 667.7 664.2 668.0 665.0 668.0C665.7 668.0 666.0 667.7 666.0 667.0ZM388.0 665.0C388.0 663.9 387.6 663.8 386.5 664.5C385.8 664.9 385.8 665.1 386.5 665.5C387.6 666.2 388.0 666.1 388.0 665.0ZM391.5 663.5C392.2 663.1 392.2 662.9 391.5 662.5C390.7 662.0 390.0 662.3 390.0 663.3C390.0 664.1 390.4 664.2 391.5 663.5ZM672.0 663.0C672.0 662.3 671.7 662.0 671.0 662.0C670.3 662.0 670.0 662.3 670.0 663.0C670.0 663.7 670.3 664.0 671.0 664.0C671.7 664.0 672.0 663.7 672.0 663.0ZM678.0 663.0C678.0 662.3 677.7 662.0 677.0 662.0C676.3 662.0 676.0 662.3 676.0 663.0C676.0 663.7 676.3 664.0 677.0 664.0C677.7 664.0 678.0 663.7 678.0 663.0ZM410.0 659.3C410.0 658.0 409.4 657.0 408.7 657.0C408.3 657.0 408.0 657.2 408.0 657.5C408.0 657.8 407.6 658.0 407.0 658.0C406.4 658.0 406.0 657.8 406.0 657.5C406.0 657.2 405.6 657.0 405.0 657.0C404.4 657.0 404.0 657.2 404.0 657.5C404.0 657.8 404.4 658.0 405.0 658.0C405.7 658.0 406.0 658.3 406.0 659.0C406.0 659.8 406.3 660.0 408.0 660.0C409.4 660.0 410.0 659.8 410.0 659.3ZM658.0 658.0C658.0 656.3 657.8 656.0 657.0 656.0C656.2 656.0 656.0 656.3 656.0 658.0C656.0 659.7 656.2 660.0 657.0 660.0C657.8 660.0 658.0 659.7 658.0 658.0ZM666.0 658.0C666.0 656.9 665.8 656.0 665.5 656.0C665.2 656.0 665.0 656.4 665.0 657.0C665.0 657.5 664.7 658.0 664.4 658.1C663.9 658.3 664.0 658.5 664.5 659.1C665.7 660.4 666.0 660.2 666.0 658.0ZM664.0 657.2C664.0 656.8 663.7 656.5 663.2 656.5C662.8 656.5 662.3 656.2 662.2 655.8C661.6 654.3 660.0 654.9 660.0 656.5C660.0 657.9 660.1 658.0 662.0 658.0C663.4 658.0 664.0 657.8 664.0 657.2ZM442.0 655.0C442.0 654.3 441.7 654.0 441.0 654.0C440.3 654.0 440.0 654.3 440.0 655.0C440.0 655.7 440.3 656.0 441.0 656.0C441.7 656.0 442.0 655.7 442.0 655.0ZM432.0 653.0C432.0 651.9 430.6 651.7 429.0 652.5C427.5 653.3 427.8 653.8 430.0 653.9C431.7 654.0 432.0 653.8 432.0 653.0ZM476.0 652.0C476.0 650.3 475.8 650.0 475.0 650.0C474.2 650.0 474.0 650.3 474.0 652.0C474.0 653.7 474.2 654.0 475.0 654.0C475.8 654.0 476.0 653.7 476.0 652.0ZM486.0 653.0C486.0 652.3 486.3 652.0 487.0 652.0C487.7 652.0 488.0 651.7 488.0 651.0C488.0 650.4 487.7 650.0 487.2 650.0C486.8 650.0 486.3 650.5 486.1 651.0C486.0 651.6 485.5 652.0 484.9 652.0C484.3 652.0 484.0 652.4 484.0 653.0C484.0 653.7 484.3 654.0 485.0 654.0C485.7 654.0 486.0 653.7 486.0 653.0ZM554.0 653.0C554.0 652.3 553.7 652.0 553.0 652.0C552.3 652.0 552.0 652.3 552.0 653.0C552.0 653.7 552.3 654.0 553.0 654.0C553.7 654.0 554.0 653.7 554.0 653.0ZM472.0 651.5C472.0 651.2 471.8 651.0 471.5 651.0C471.2 651.0 471.0 650.6 471.0 650.2C471.0 649.4 469.6 647.7 469.3 648.1C468.7 648.6 470.3 652.0 471.1 652.0C471.6 652.0 472.0 651.8 472.0 651.5ZM512.0 651.0C512.0 650.3 511.7 650.0 511.0 650.0C510.3 650.0 510.0 649.7 510.0 649.0C510.0 648.3 509.7 648.0 509.0 648.0C508.3 648.0 508.0 648.3 508.0 649.0C508.0 649.7 508.3 650.0 509.0 650.0C509.7 650.0 510.0 650.3 510.0 651.0C510.0 651.7 510.3 652.0 511.0 652.0C511.7 652.0 512.0 651.7 512.0 651.0ZM590.0 650.5C590.0 650.2 589.5 650.0 589.0 650.0C588.3 650.0 588.0 649.7 588.0 649.0C588.0 647.9 587.6 647.8 586.5 648.5C585.9 649.0 585.9 649.1 586.4 649.3C586.8 649.5 587.3 649.9 587.7 650.3C588.3 651.1 590.0 651.2 590.0 650.5ZM467.5 649.2C467.5 648.4 466.2 647.7 465.7 648.2C465.4 648.5 466.5 650.0 467.1 650.0C467.3 650.0 467.5 649.7 467.5 649.2ZM486.0 649.0C486.0 647.8 485.7 647.7 484.7 648.7C483.7 649.7 483.8 650.0 485.0 650.0C485.7 650.0 486.0 649.7 486.0 649.0ZM506.0 649.0C506.0 648.1 505.7 648.0 503.0 648.0C499.8 648.0 499.6 648.1 500.6 649.3C501.7 650.4 506.0 650.2 506.0 649.0ZM562.0 649.0C562.0 648.3 561.7 648.0 561.0 648.0C560.3 648.0 560.0 648.3 560.0 649.0C560.0 649.7 560.3 650.0 561.0 650.0C561.7 650.0 562.0 649.7 562.0 649.0ZM570.0 649.1C570.0 648.4 569.6 648.2 568.0 648.1C566.3 648.1 566.0 648.2 566.0 649.0C566.0 649.8 566.4 650.0 568.0 650.0C569.6 650.0 570.0 649.8 570.0 649.1ZM578.0 649.0C578.0 648.3 577.7 648.0 577.0 648.0C576.3 648.0 576.0 648.3 576.0 649.0C576.0 649.7 576.3 650.0 577.0 650.0C577.7 650.0 578.0 649.7 578.0 649.0ZM349.2 565.9C349.2 538.2 349.2 538.2 348.1 538.4C347.4 538.5 346.6 538.1 346.2 537.6C345.4 536.5 343.8 537.7 344.3 539.1C344.5 539.7 344.3 540.3 343.7 540.8C342.4 541.7 342.2 541.7 341.9 540.5C341.7 539.8 341.2 539.5 340.3 539.5C338.5 539.5 338.2 540.4 339.5 541.7C340.6 542.9 340.6 542.9 339.4 543.3C338.8 543.5 337.3 544.3 336.2 545.1C335.0 545.9 333.9 546.5 333.8 546.5C333.6 546.5 332.1 547.3 330.4 548.4C328.6 549.4 326.6 550.6 325.7 551.0C324.9 551.4 323.4 552.3 322.2 553.0C321.1 553.7 319.6 554.6 318.8 555.0C317.9 555.4 316.4 556.3 315.2 557.0C314.1 557.7 312.6 558.6 311.8 559.0C310.9 559.4 309.4 560.3 308.2 561.0C307.1 561.7 305.6 562.6 304.8 563.0C303.9 563.4 302.6 564.1 301.9 564.6C299.9 566.0 291.9 570.2 289.8 571.0C286.2 572.4 279.8 573.0 278.1 572.0C277.3 571.6 275.5 571.0 275.0 570.9C272.8 570.7 268.9 564.7 267.5 559.2C266.6 556.0 266.2 351.2 267.0 351.8C267.3 351.9 268.1 351.7 268.8 351.3C269.4 350.9 270.2 350.5 270.5 350.5C270.8 350.5 272.6 349.8 274.4 349.0C276.2 348.1 278.2 347.2 278.8 347.0C280.4 346.4 282.7 345.3 283.0 345.0C283.1 344.8 285.9 343.4 289.2 341.7C298.9 336.8 306.6 332.8 308.8 331.5C309.9 330.9 312.3 329.5 314.2 328.5C316.2 327.5 318.6 326.1 319.8 325.5C320.9 324.9 323.3 323.5 325.2 322.5C327.2 321.5 329.6 320.1 330.8 319.5C331.9 318.9 334.3 317.5 336.2 316.5C338.2 315.5 340.6 314.1 341.8 313.5C342.9 312.9 344.9 311.7 346.4 310.9C347.9 310.1 349.7 309.1 350.4 308.6C351.1 308.1 352.4 307.4 353.2 307.0C354.1 306.6 355.4 305.9 356.1 305.4C356.8 304.9 358.6 303.9 360.1 303.1C361.6 302.3 363.6 301.1 364.8 300.5C365.9 299.9 367.6 298.9 368.8 298.3C369.9 297.7 370.9 297.1 371.0 297.0C371.3 296.7 373.2 295.6 375.8 294.3C376.9 293.7 377.9 293.1 378.0 293.0C378.2 292.8 378.6 292.5 382.4 290.4C383.4 289.8 384.8 289.0 385.5 288.5C386.2 288.1 387.4 287.4 388.2 287.0C389.1 286.6 390.6 285.7 391.8 285.0C392.9 284.3 394.4 283.4 395.2 283.0C396.1 282.6 396.9 282.1 397.0 282.0C397.2 281.8 397.6 281.5 401.4 279.4C402.4 278.8 403.8 278.0 404.5 277.5C405.2 277.1 406.4 276.4 407.2 276.0C408.1 275.6 409.3 274.9 410.0 274.5C410.7 274.0 412.1 273.1 413.1 272.6C414.2 272.0 415.8 271.1 416.8 270.5C417.7 269.9 419.3 269.0 420.4 268.4C421.4 267.9 422.8 267.0 423.5 266.5C424.2 266.1 425.4 265.4 426.2 265.0C427.1 264.6 427.9 264.1 428.0 264.0C428.2 263.8 428.6 263.5 432.4 261.4C433.4 260.8 434.8 260.0 435.5 259.5C436.2 259.1 437.4 258.4 438.2 258.0C439.1 257.6 440.6 256.7 441.8 256.0C442.9 255.3 444.4 254.4 445.2 254.0C446.1 253.6 446.9 253.1 447.0 253.0C447.2 252.8 447.6 252.5 451.4 250.4C452.4 249.8 453.8 249.0 454.6 248.4C455.3 247.9 456.1 247.5 456.2 247.5C456.4 247.5 457.6 246.8 458.8 246.0C459.9 245.2 461.1 244.5 461.2 244.5C461.4 244.5 462.6 243.8 463.7 243.0C464.9 242.2 466.1 241.5 466.3 241.5C466.4 241.5 467.2 241.1 467.9 240.6C468.7 240.0 470.1 239.1 471.1 238.6C472.2 238.0 473.8 237.1 474.7 236.5C475.6 236.0 476.9 235.3 477.6 234.9C478.2 234.6 478.9 234.1 479.0 234.0C479.2 233.8 479.6 233.5 483.4 231.4C484.4 230.8 485.8 230.0 486.6 229.4C487.3 228.9 488.1 228.5 488.2 228.5C488.4 228.5 489.6 227.8 490.8 227.0C491.9 226.2 493.1 225.5 493.3 225.5C493.4 225.5 494.6 224.8 495.8 224.0C496.9 223.2 498.1 222.5 498.2 222.5C498.4 222.5 499.6 221.8 500.7 221.0C501.9 220.2 503.1 219.5 503.2 219.5C503.4 219.5 504.5 218.9 505.7 218.1C506.8 217.3 508.4 216.4 509.2 216.0C510.1 215.6 510.9 215.1 511.0 215.0C511.2 214.8 512.4 214.1 514.8 212.8C515.3 212.5 515.9 212.1 516.0 212.0C516.2 211.8 516.6 211.5 520.4 209.4C521.4 208.8 522.8 208.0 523.6 207.4C524.3 206.9 525.1 206.5 525.2 206.5C525.4 206.5 526.6 205.8 527.7 205.0C528.9 204.2 530.2 203.5 530.5 203.5C530.8 203.5 531.0 203.3 531.0 203.0C531.0 202.7 531.2 202.5 531.5 202.5C531.8 202.5 533.4 201.6 535.0 200.5C536.6 199.4 538.1 198.5 538.3 198.5C538.4 198.5 539.6 197.8 540.8 197.0C541.9 196.2 543.1 195.5 543.2 195.5C543.4 195.5 544.6 194.8 545.7 194.0C546.9 193.2 548.1 192.5 548.2 192.5C548.4 192.5 549.6 191.8 550.8 191.0C551.9 190.2 553.2 189.5 553.5 189.5C553.8 189.5 554.0 189.3 554.0 189.0C554.0 188.7 554.2 188.5 554.5 188.5C554.8 188.5 556.4 187.6 558.0 186.5C559.6 185.4 561.1 184.5 561.3 184.5C561.4 184.5 562.6 183.8 563.7 183.0C564.9 182.2 566.2 181.5 566.5 181.5C566.8 181.5 567.0 181.3 567.0 181.0C567.0 180.7 567.2 180.5 567.5 180.5C567.8 180.5 569.4 179.6 571.0 178.5C572.6 177.4 574.1 176.5 574.3 176.5C574.4 176.5 575.6 175.8 576.7 175.0C577.9 174.2 579.2 173.5 579.5 173.5C579.8 173.5 580.0 173.3 580.0 173.1C580.0 172.9 580.6 172.4 581.4 172.0C582.1 171.6 583.7 170.7 584.8 169.9C586.0 169.1 587.1 168.5 587.2 168.5C587.4 168.5 589.2 167.4 591.2 166.0C593.3 164.6 595.2 163.5 595.5 163.5C595.8 163.5 596.0 163.3 596.0 163.0C596.0 162.7 596.2 162.5 596.5 162.5C596.8 162.5 598.4 161.6 600.0 160.5C601.6 159.4 603.2 158.5 603.5 158.5C603.8 158.5 604.0 158.3 604.0 158.1C604.0 157.9 604.6 157.4 605.4 157.0C606.1 156.6 608.4 155.2 610.4 153.9C612.3 152.6 614.1 151.5 614.2 151.5C614.4 151.5 618.2 149.0 622.8 146.0C627.3 143.0 631.2 140.5 631.5 140.5C631.8 140.5 632.0 140.3 632.0 140.1C632.0 139.9 632.6 139.3 633.4 139.0C634.1 138.6 635.2 137.9 635.7 137.4C636.3 136.9 637.0 136.5 637.3 136.5C637.6 136.5 638.0 136.3 638.1 136.1C638.2 135.9 640.0 134.5 642.2 133.0C644.5 131.5 647.3 129.5 648.5 128.6L650.8 126.9L650.9 156.7C650.9 173.1 650.9 199.9 650.9 216.2L650.8 245.9L648.7 245.0C647.5 244.4 646.4 243.8 646.2 243.5C646.1 243.2 645.0 242.5 643.8 242.0C642.7 241.4 641.1 240.5 640.2 240.0C639.4 239.5 637.8 238.6 636.7 238.0C635.5 237.5 634.4 236.8 634.3 236.5C634.1 236.3 632.7 235.4 631.1 234.7C629.5 233.9 627.9 233.0 627.4 232.6C626.1 231.5 621.9 229.5 621.0 229.5C620.5 229.5 620.0 229.3 619.8 229.2C618.8 228.1 607.9 227.9 606.9 228.9C606.6 229.2 605.9 229.5 605.4 229.5C604.5 229.5 600.3 231.5 600.1 232.1C600.0 232.3 599.7 232.5 599.3 232.5C599.0 232.5 598.2 233.0 597.5 233.5C595.8 234.8 594.8 234.8 594.7 233.3C594.4 228.1 588.6 225.3 583.8 228.0C582.8 228.6 581.2 229.5 580.1 230.1C579.1 230.6 578.0 231.3 577.8 231.5C577.5 231.7 576.4 232.4 575.4 232.9C570.5 235.7 569.7 236.2 568.4 237.1C567.7 237.6 566.9 238.0 566.7 238.0C566.6 238.0 565.8 238.4 565.1 238.9C564.3 239.5 562.9 240.4 561.9 240.9C560.8 241.5 559.2 242.4 558.2 243.0C557.3 243.5 555.7 244.5 554.6 245.1C553.6 245.6 552.2 246.5 551.4 247.1C550.7 247.6 549.9 248.0 549.7 248.0C549.6 248.0 548.8 248.4 548.1 248.9C546.8 249.8 546.0 250.3 541.1 253.1C540.1 253.6 539.0 254.3 538.8 254.5C538.5 254.7 537.4 255.4 536.4 255.9C531.5 258.7 530.7 259.2 529.4 260.1C528.7 260.6 527.9 261.0 527.8 261.0C527.6 261.0 526.8 261.4 526.1 261.9C525.3 262.5 523.9 263.4 522.9 263.9C521.8 264.5 520.2 265.4 519.2 266.0C518.3 266.6 516.7 267.5 515.6 268.1C514.6 268.6 513.2 269.5 512.4 270.1C511.7 270.6 510.9 271.0 510.8 271.0C510.6 271.0 509.4 271.7 508.2 272.5C507.1 273.3 505.9 274.0 505.7 274.0C505.6 274.0 504.8 274.4 504.1 274.9C503.3 275.5 501.9 276.4 500.9 276.9C499.8 277.5 498.2 278.4 497.2 279.0C496.3 279.5 494.7 280.5 493.6 281.1C492.6 281.6 491.2 282.5 490.4 283.1C489.7 283.6 488.9 284.0 488.8 284.0C488.6 284.0 487.5 284.6 486.3 285.4C485.2 286.2 483.6 287.1 482.8 287.5C481.9 287.9 481.1 288.4 481.0 288.5C480.8 288.7 480.4 289.0 476.6 291.1C475.6 291.7 474.2 292.5 473.4 293.1C472.7 293.6 471.9 294.0 471.8 294.0C471.6 294.0 470.4 294.7 469.2 295.5C468.1 296.3 466.9 297.0 466.7 297.0C466.6 297.0 465.8 297.4 465.1 297.9C464.3 298.5 462.9 299.4 461.9 299.9C460.8 300.5 459.2 301.4 458.2 302.0C457.3 302.5 455.7 303.5 454.6 304.1C453.6 304.6 452.2 305.5 451.4 306.1C450.7 306.6 449.9 307.0 449.8 307.0C449.6 307.0 448.5 307.6 447.3 308.4C446.2 309.2 444.6 310.1 443.8 310.5C442.9 310.9 442.1 311.4 442.0 311.5C441.8 311.7 441.4 312.0 437.6 314.1C436.6 314.7 435.2 315.5 434.4 316.1C433.7 316.6 432.9 317.0 432.8 317.0C432.6 317.0 431.4 317.7 430.2 318.5C429.1 319.3 427.9 320.0 427.7 320.0C427.6 320.0 426.8 320.4 426.1 320.9C425.3 321.5 423.9 322.4 422.9 322.9C421.8 323.5 420.2 324.4 419.2 325.0C418.3 325.6 416.7 326.5 415.6 327.1C414.6 327.6 413.2 328.5 412.4 329.1C411.7 329.6 410.9 330.0 410.8 330.0C410.6 330.0 409.8 330.4 409.1 330.9C408.3 331.5 406.9 332.4 405.9 332.9C404.8 333.5 403.2 334.4 402.2 335.0C401.3 335.5 399.7 336.5 398.6 337.1C397.6 337.6 396.2 338.5 395.4 339.1C394.7 339.6 394.0 340.0 393.8 340.0C392.1 340.0 386.4 346.3 384.5 350.3C378.2 363.1 383.1 372.9 393.1 367.6C396.7 365.7 399.6 364.0 400.2 363.5C400.5 363.3 401.6 362.6 402.6 362.1C407.5 359.3 408.3 358.8 409.6 357.9C410.3 357.4 411.1 357.0 411.2 357.0C411.4 357.0 412.2 356.6 412.9 356.1C413.7 355.5 415.1 354.6 416.1 354.1C417.2 353.5 418.8 352.5 419.8 352.0C420.7 351.4 422.3 350.5 423.4 349.9C424.4 349.4 425.8 348.5 426.6 347.9C427.3 347.4 428.1 347.0 428.2 347.0C428.4 347.0 429.6 346.3 430.7 345.5C431.9 344.7 433.1 344.0 433.3 344.0C433.4 344.0 434.2 343.6 434.9 343.1C435.7 342.5 437.1 341.6 438.1 341.1C439.2 340.5 440.8 339.6 441.8 339.0C442.7 338.4 444.3 337.5 445.4 336.9C446.4 336.4 447.8 335.5 448.6 334.9C449.3 334.4 450.1 334.0 450.2 334.0C450.4 334.0 451.2 333.6 451.9 333.1C453.2 332.2 454.0 331.7 458.9 328.9C459.9 328.4 461.0 327.7 461.2 327.5C461.5 327.3 462.6 326.6 463.6 326.1C468.5 323.3 469.3 322.8 470.6 321.9C471.3 321.4 472.1 321.0 472.2 321.0C472.4 321.0 473.2 320.6 473.9 320.1C474.7 319.5 476.1 318.6 477.1 318.1C478.2 317.5 479.8 316.5 480.8 316.0C481.7 315.4 483.3 314.5 484.4 313.9C485.4 313.4 486.8 312.5 487.6 311.9C488.3 311.4 489.1 311.0 489.2 311.0C489.4 311.0 490.6 310.3 491.7 309.5C492.9 308.7 494.1 308.0 494.3 308.0C494.4 308.0 495.2 307.6 495.9 307.1C496.7 306.5 498.1 305.6 499.1 305.1C500.2 304.5 501.8 303.6 502.8 303.0C503.7 302.4 505.3 301.5 506.4 300.9C507.4 300.4 508.8 299.5 509.6 298.9C510.3 298.4 511.1 298.0 511.2 298.0C511.4 298.0 512.6 297.3 513.8 296.5C514.9 295.7 516.1 295.0 516.3 295.0C516.4 295.0 517.2 294.6 517.9 294.1C518.7 293.5 520.1 292.6 521.1 292.1C522.2 291.5 523.8 290.5 524.8 290.0C525.7 289.4 527.3 288.5 528.4 287.9C529.4 287.4 530.8 286.5 531.6 285.9C532.3 285.4 533.1 285.0 533.2 285.0C533.4 285.0 534.2 284.6 534.9 284.1C535.7 283.5 537.1 282.6 538.1 282.1C539.2 281.5 540.8 280.5 541.8 280.0C542.7 279.4 544.3 278.5 545.4 277.9C546.4 277.4 547.8 276.5 548.6 275.9C549.3 275.4 550.1 275.0 550.2 275.0C550.4 275.0 551.6 274.3 552.7 273.5C553.9 272.7 555.1 272.0 555.3 272.0C555.4 272.0 556.2 271.6 556.9 271.1C557.7 270.5 559.1 269.6 560.1 269.1C561.2 268.5 562.8 267.5 563.8 267.0C564.7 266.4 566.3 265.5 567.4 264.9C568.4 264.4 570.2 263.2 571.4 262.4L573.5 261.0L573.5 335.2C573.5 405.4 573.5 409.4 572.6 409.7C572.1 409.8 570.6 410.6 569.2 411.5C567.9 412.3 566.4 413.2 566.0 413.3C565.6 413.5 564.4 414.3 563.2 415.0C562.1 415.7 560.6 416.6 559.8 417.0C558.9 417.4 557.4 418.3 556.2 419.0C555.1 419.7 553.6 420.6 552.8 421.0C551.9 421.4 550.4 422.3 549.2 423.0C548.1 423.7 546.6 424.6 545.8 425.0C544.9 425.4 543.4 426.3 542.2 427.0C541.1 427.7 539.6 428.6 538.8 429.0C537.9 429.4 536.4 430.3 535.2 431.0C534.1 431.7 532.6 432.6 531.8 433.0C530.9 433.4 529.4 434.3 528.2 435.0C527.1 435.7 525.6 436.6 524.8 437.0C523.9 437.4 523.1 437.9 523.0 438.0C522.7 438.3 520.8 439.4 518.2 440.7C517.1 441.3 516.1 441.9 516.0 442.0C515.7 442.3 513.8 443.4 511.2 444.7C510.1 445.3 509.1 445.9 509.0 446.0C508.9 446.1 508.2 446.6 507.6 446.9C505.7 448.0 503.2 449.4 501.2 450.5C500.3 451.1 498.7 451.9 497.8 452.5C496.8 453.1 495.2 453.9 494.2 454.5C493.3 455.1 491.7 455.9 490.8 456.5C489.8 457.1 488.2 457.9 487.2 458.5C486.3 459.1 484.7 460.0 483.6 460.6C482.6 461.1 481.2 462.0 480.5 462.5C479.8 462.9 478.6 463.6 477.8 464.0C476.9 464.4 475.4 465.3 474.2 466.0C473.1 466.7 471.6 467.6 470.8 468.0C469.9 468.4 468.4 469.3 467.2 470.0C466.1 470.7 464.6 471.6 463.8 472.0C462.9 472.4 461.4 473.3 460.2 474.0C459.1 474.7 457.6 475.6 456.8 476.0C455.9 476.4 454.4 477.3 453.2 478.0C452.1 478.7 450.6 479.6 449.8 480.0C448.9 480.4 447.4 481.3 446.2 482.0C445.1 482.7 443.6 483.6 442.8 484.0C441.9 484.4 441.1 484.9 441.0 485.0C440.7 485.3 438.8 486.4 436.2 487.7C435.1 488.3 434.1 488.9 434.0 489.0C433.7 489.3 431.8 490.4 429.2 491.7C428.1 492.3 427.1 492.9 427.0 493.0C426.9 493.1 426.2 493.6 425.6 493.9C423.7 495.0 421.2 496.4 419.2 497.5C418.3 498.1 416.7 498.9 415.8 499.5C414.8 500.1 413.2 500.9 412.2 501.5C411.3 502.1 409.7 503.0 408.6 503.5C406.3 504.8 403.5 507.5 403.5 508.3C403.5 508.7 403.1 509.2 402.6 509.6C402.1 510.0 401.5 510.9 401.3 511.6C401.1 512.3 400.4 513.6 399.8 514.4C399.1 515.2 398.5 516.1 398.5 516.4C398.5 516.6 397.8 517.5 397.0 518.2C396.2 519.0 395.5 520.2 395.5 520.8C395.5 521.4 395.1 522.3 394.5 522.8C393.9 523.2 393.5 523.9 393.5 524.2C393.5 524.6 393.1 525.3 392.5 525.8C391.9 526.2 391.5 527.0 391.5 527.3C391.5 527.7 391.0 528.0 390.2 528.0C388.7 528.0 388.0 529.4 389.2 530.3C389.9 530.8 389.9 530.9 389.3 531.2C388.8 531.3 388.5 531.8 388.5 532.2C388.5 532.5 388.1 533.3 387.5 533.8C386.9 534.2 386.5 534.9 386.5 535.1C386.5 535.4 385.8 536.6 385.0 537.8C384.2 538.9 383.5 540.1 383.5 540.4C383.5 540.6 383.1 541.3 382.5 541.8C381.9 542.2 381.5 543.0 381.5 543.3C381.5 543.7 381.1 544.3 380.5 544.6C379.9 545.0 379.5 545.5 379.5 545.8C379.5 546.6 378.1 549.3 377.2 550.0C376.8 550.3 376.5 550.9 376.5 551.2C376.5 551.6 376.1 552.2 375.7 552.5C375.3 552.9 374.7 553.7 374.4 554.2C374.2 554.8 373.5 555.9 373.0 556.8C372.5 557.6 371.8 558.7 371.6 559.3C371.3 559.8 370.7 560.6 370.3 561.0C369.9 561.3 369.5 561.8 369.5 562.1C369.5 562.4 368.8 563.6 368.0 564.8C367.2 565.9 366.5 567.1 366.5 567.4C366.5 567.6 366.1 568.3 365.5 568.8C364.9 569.2 364.5 569.9 364.5 570.1C364.5 570.4 363.8 571.6 363.0 572.8C362.2 573.9 361.5 575.1 361.5 575.4C361.5 575.6 361.1 576.3 360.5 576.8C359.9 577.2 359.5 577.8 359.5 578.1C359.5 578.3 358.8 579.5 358.0 580.7C357.2 581.9 356.5 583.1 356.5 583.4C356.5 583.6 356.1 584.3 355.5 584.8C354.9 585.2 354.5 585.9 354.5 586.3C354.5 586.6 354.1 587.2 353.7 587.5C353.3 587.9 352.7 588.7 352.4 589.2C351.6 591.0 350.2 593.2 349.7 593.3C349.4 593.4 349.2 583.2 349.2 565.9ZM766.5 580.5C766.0 579.7 765.5 579.0 765.5 578.8C765.5 578.7 764.4 576.9 763.0 574.8C761.6 572.7 760.5 570.9 760.5 570.7C760.5 570.6 759.4 568.8 758.0 566.8C756.6 564.7 755.5 562.9 755.5 562.7C755.5 562.6 754.4 560.8 753.0 558.8C751.6 556.8 750.5 555.0 750.5 554.8C750.5 554.6 749.4 552.8 748.0 550.8C746.6 548.8 745.5 547.0 745.5 546.8C745.5 546.6 744.4 544.8 743.0 542.8C741.6 540.7 740.5 538.9 740.5 538.8C740.5 538.6 739.4 536.8 738.0 534.8C736.6 532.7 735.5 530.8 735.5 530.6C735.5 529.9 731.6 526.9 729.5 525.8C728.5 525.3 727.1 524.5 726.2 524.0C725.4 523.5 723.8 522.6 722.7 522.0C721.6 521.5 720.4 520.7 720.0 520.3C719.7 519.9 719.2 519.6 719.0 519.8C718.8 519.9 718.4 519.8 718.3 519.5C718.1 519.2 717.0 518.5 715.8 518.0C714.5 517.5 713.4 516.8 713.3 516.5C713.1 516.3 711.5 515.3 709.8 514.5C708.0 513.7 706.4 512.7 706.2 512.5C706.1 512.2 705.0 511.5 703.8 511.0C702.7 510.4 701.1 509.5 700.2 509.0C699.4 508.5 697.8 507.6 696.7 507.0C695.5 506.5 694.4 505.8 694.3 505.5C694.1 505.3 692.5 504.3 690.8 503.5C689.0 502.7 687.4 501.7 687.2 501.5C687.1 501.2 686.0 500.5 684.8 500.0C683.7 499.4 682.1 498.5 681.2 498.0C680.4 497.5 678.8 496.6 677.7 496.0C676.6 495.5 675.4 494.7 675.0 494.3C674.7 493.9 674.2 493.6 674.0 493.8C673.8 493.9 673.4 493.8 673.3 493.5C673.1 493.2 672.0 492.5 670.8 492.0C669.5 491.5 668.4 490.8 668.3 490.5C668.1 490.3 666.5 489.3 664.8 488.5C663.0 487.7 661.4 486.7 661.2 486.5C661.1 486.2 660.0 485.5 658.8 485.0C657.7 484.4 656.1 483.5 655.2 483.0C654.4 482.5 652.8 481.6 651.7 481.0C650.5 480.5 649.4 479.8 649.3 479.5C649.1 479.3 647.5 478.3 645.8 477.5C644.0 476.7 642.4 475.7 642.2 475.5C642.1 475.2 641.0 474.5 639.8 474.0C638.7 473.4 637.1 472.5 636.2 472.0C635.4 471.5 633.8 470.6 632.7 470.0C631.6 469.5 630.4 468.7 630.0 468.3C629.7 467.9 629.2 467.6 629.0 467.8C628.8 467.9 628.4 467.8 628.3 467.5C628.1 467.2 627.0 466.5 625.8 466.0C624.5 465.5 623.4 464.8 623.3 464.5C623.1 464.3 621.5 463.3 619.8 462.5C618.0 461.7 616.4 460.7 616.2 460.5C616.1 460.2 615.0 459.5 613.8 459.0C612.7 458.4 611.1 457.5 610.2 457.0C609.4 456.5 607.8 455.6 606.7 455.0C605.5 454.5 604.4 453.8 604.3 453.5C604.1 453.2 603.1 452.6 602.1 452.2C595.2 449.0 586.4 438.8 582.9 430.0C579.2 421.0 579.5 427.7 579.5 336.7C579.5 256.8 579.5 254.0 581.0 251.0C582.5 248.0 589.8 246.0 592.2 248.0C592.7 248.3 593.0 248.4 593.0 248.2C593.0 248.0 593.5 248.3 594.0 248.8C594.5 249.2 595.0 249.5 595.0 249.3C595.0 249.0 595.4 249.2 595.9 249.6C596.4 250.0 597.6 250.7 598.6 251.2C599.5 251.6 600.6 252.3 601.0 252.7C601.3 253.1 601.8 253.4 602.0 253.2C602.2 253.1 602.6 253.2 602.7 253.5C602.9 253.8 604.0 254.5 605.2 255.0C606.5 255.5 607.6 256.2 607.7 256.5C607.9 256.7 609.5 257.7 611.2 258.5C613.0 259.3 614.6 260.3 614.8 260.5C614.9 260.8 616.0 261.5 617.2 262.0C618.3 262.6 619.9 263.5 620.8 264.0C621.6 264.5 623.2 265.4 624.3 266.0C625.5 266.5 626.6 267.2 626.7 267.5C626.9 267.7 628.5 268.7 630.2 269.5C632.0 270.3 633.6 271.3 633.8 271.5C633.9 271.8 635.0 272.5 636.2 273.0C637.3 273.6 638.9 274.5 639.8 275.0C640.6 275.5 642.2 276.4 643.3 277.0C644.4 277.5 645.6 278.3 646.0 278.7C646.3 279.1 646.8 279.4 647.0 279.2C647.2 279.1 647.6 279.2 647.7 279.5C647.9 279.8 649.0 280.5 650.2 281.0C651.5 281.5 652.6 282.2 652.7 282.5C652.9 282.7 654.5 283.7 656.2 284.5C658.0 285.3 659.6 286.3 659.8 286.5C659.9 286.8 661.0 287.5 662.2 288.0C663.3 288.6 664.9 289.5 665.8 290.0C666.6 290.5 668.2 291.4 669.3 292.0C670.4 292.5 671.6 293.3 672.0 293.7C672.3 294.1 672.8 294.4 673.0 294.2C673.2 294.1 673.6 294.2 673.7 294.5C673.9 294.8 675.0 295.5 676.2 296.0C677.5 296.5 678.6 297.2 678.7 297.5C678.9 297.7 680.5 298.7 682.2 299.5C684.0 300.3 685.6 301.3 685.8 301.5C685.9 301.8 687.0 302.5 688.2 303.0C689.3 303.6 690.9 304.5 691.8 305.0C692.6 305.5 694.2 306.4 695.3 307.0C696.5 307.5 697.6 308.2 697.7 308.5C697.9 308.7 699.5 309.7 701.2 310.5C703.0 311.3 704.6 312.3 704.8 312.5C704.9 312.8 706.0 313.5 707.2 314.0C708.3 314.6 709.9 315.5 710.8 316.0C711.6 316.5 713.2 317.4 714.3 318.0C715.4 318.5 716.6 319.3 717.0 319.7C717.3 320.1 717.8 320.4 718.0 320.2C718.2 320.1 718.6 320.2 718.7 320.5C718.9 320.8 720.0 321.5 721.2 322.0C722.5 322.5 723.6 323.2 723.7 323.5C723.9 323.7 725.5 324.7 727.2 325.5C729.0 326.3 730.6 327.3 730.8 327.5C730.9 327.8 732.0 328.5 733.2 329.0C734.3 329.6 735.9 330.5 736.8 331.0C737.6 331.5 739.2 332.4 740.3 333.0C741.4 333.5 742.6 334.3 743.0 334.7C743.3 335.1 743.8 335.4 744.0 335.2C744.2 335.1 744.6 335.2 744.7 335.5C744.9 335.8 746.0 336.5 747.2 337.0C748.5 337.5 749.6 338.2 749.7 338.5C749.9 338.7 751.5 339.7 753.2 340.5C755.0 341.3 756.6 342.3 756.8 342.5C756.9 342.8 758.0 343.5 759.2 344.0C760.3 344.6 761.9 345.5 762.8 346.0C763.6 346.5 765.2 347.4 766.3 348.0C767.5 348.5 768.6 349.2 768.7 349.5C768.9 349.7 770.5 350.7 772.2 351.5C774.0 352.3 775.6 353.3 775.8 353.5C775.9 353.8 777.0 354.5 778.2 355.0C779.3 355.6 780.9 356.5 781.8 357.0C782.6 357.5 784.2 358.4 785.3 359.0C786.4 359.5 787.6 360.3 788.0 360.7C788.3 361.1 788.8 361.4 789.0 361.2C789.2 361.1 789.6 361.2 789.7 361.5C789.9 361.8 791.0 362.5 792.2 363.0C793.5 363.5 794.6 364.2 794.7 364.5C794.9 364.7 796.5 365.6 798.2 366.5C799.9 367.3 801.6 368.3 802.0 368.7C802.3 369.2 802.8 369.5 803.1 369.5C804.4 369.5 813.5 378.8 813.5 380.1C813.5 380.4 814.1 381.5 814.9 382.7C816.3 384.8 816.9 386.2 818.5 392.2C819.7 396.6 820.1 561.2 818.9 565.2C818.1 567.7 815.4 570.5 813.6 570.6C810.5 570.8 807.3 570.5 806.7 569.9C806.3 569.6 806.0 569.5 806.0 569.7C806.0 569.8 805.3 569.5 804.4 569.0C803.5 568.5 801.4 567.4 799.6 566.5C797.9 565.7 796.4 564.7 796.2 564.5C796.1 564.2 795.0 563.5 793.8 563.0C792.7 562.4 791.1 561.5 790.2 561.0C789.4 560.5 787.8 559.6 786.7 559.0C785.6 558.5 784.4 557.7 784.0 557.3C783.7 556.9 783.2 556.6 783.0 556.8C782.8 556.9 782.4 556.8 782.3 556.5C782.1 556.2 781.0 555.5 779.8 555.0C778.5 554.5 777.4 553.8 777.2 553.5C777.1 553.2 776.0 552.5 774.8 552.0C772.1 550.6 770.8 549.9 769.8 549.0C767.6 547.2 767.5 548.0 767.6 565.5C767.7 574.6 767.7 582.0 767.7 582.0C767.6 582.0 767.1 581.3 766.5 580.5ZM331.9 546.9C332.6 546.0 331.5 544.5 330.1 544.5C329.0 544.5 328.7 545.2 329.3 546.7C329.7 547.7 331.2 547.8 331.9 546.9ZM336.7 544.1C337.9 542.7 336.5 541.2 335.0 542.1C333.5 543.1 333.8 544.7 335.5 545.0C335.7 545.0 336.2 544.6 336.7 544.1ZM324.8 543.8C324.9 543.5 324.6 542.8 324.2 542.3C323.3 541.0 322.2 541.9 322.7 543.5C323.1 544.5 324.5 544.7 324.8 543.8ZM329.3 541.7C329.7 540.7 328.4 539.4 327.3 539.8C326.5 540.1 326.2 541.5 326.8 542.2C327.5 542.8 329.0 542.5 329.3 541.7ZM322.4 538.6C322.3 537.5 322.0 537.2 321.0 537.2C319.5 537.2 319.0 538.8 320.3 539.7C321.6 540.7 322.6 540.1 322.4 538.6ZM334.3 537.6C333.1 536.3 332.0 536.7 332.0 538.5C332.0 540.3 332.9 540.7 334.2 539.5C335.1 538.6 335.2 538.5 334.3 537.6ZM326.7 537.0C327.7 535.9 327.1 534.5 325.7 534.5C324.6 534.5 323.8 536.4 324.5 537.3C325.3 538.2 325.7 538.2 326.7 537.0ZM338.5 537.5C339.7 536.8 339.8 536.1 338.6 535.2C337.5 534.4 336.5 534.9 336.5 536.2C336.5 538.0 337.0 538.3 338.5 537.5ZM315.0 536.0C315.0 534.8 313.7 534.1 312.8 535.0C312.4 535.4 312.5 535.7 313.2 536.3C314.5 537.3 315.0 537.2 315.0 536.0ZM331.9 535.1C332.9 534.4 332.4 532.8 331.1 532.6C329.8 532.4 329.1 533.7 330.0 534.8C330.7 535.6 331.0 535.7 331.9 535.1ZM344.4 534.1C344.6 532.7 343.2 532.1 342.2 533.1C341.2 534.1 341.8 535.6 343.2 535.4C343.8 535.3 344.3 534.8 344.4 534.1ZM319.5 534.2C320.3 533.3 318.9 531.4 317.7 531.8C316.7 532.2 316.5 533.4 317.3 534.2C318.3 535.2 318.7 535.2 319.5 534.2ZM336.7 532.2C338.3 530.7 336.6 529.3 334.7 530.7C333.9 531.3 333.9 531.5 334.5 532.2C335.3 533.2 335.7 533.2 336.7 532.2ZM348.8 532.3C349.7 531.6 349.7 531.6 348.8 530.6C347.7 529.4 346.5 529.7 346.5 531.2C346.5 533.1 347.2 533.4 348.8 532.3ZM312.5 531.5C313.2 530.3 312.8 529.5 311.5 529.5C310.1 529.5 309.2 530.8 310.0 531.8C310.9 532.8 311.9 532.7 312.5 531.5ZM324.4 531.1C324.6 529.7 323.2 529.1 322.1 530.1C321.1 531.2 321.7 532.6 323.1 532.4C323.8 532.3 324.3 531.8 324.4 531.1ZM317.0 529.8C317.9 528.6 317.4 527.2 316.0 527.2C315.1 527.2 314.7 527.6 314.6 528.4C314.3 530.2 315.9 531.1 317.0 529.8ZM329.4 527.7C328.6 526.9 327.2 527.2 326.8 528.3C326.2 529.7 328.0 530.7 329.2 529.5C330.1 528.6 330.1 528.4 329.4 527.7ZM342.3 529.7C342.7 528.8 341.7 527.5 340.7 527.5C339.7 527.5 339.3 528.9 340.0 529.8C340.8 530.7 342.0 530.7 342.3 529.7ZM353.7 529.7C354.8 528.7 354.5 527.8 353.1 527.6C351.9 527.4 351.2 528.5 351.7 529.8C352.1 530.7 352.7 530.7 353.7 529.7ZM305.4 528.6C305.6 528.0 303.6 526.7 303.2 527.2C303.0 527.3 303.2 527.9 303.5 528.5C304.1 529.6 305.0 529.6 305.4 528.6ZM322.4 526.6C322.7 524.9 321.9 524.3 320.6 525.1C319.4 525.8 319.1 527.3 320.1 527.7C321.3 528.2 322.3 527.7 322.4 526.6ZM334.4 526.4C334.6 524.7 333.4 524.3 332.2 525.6C331.3 526.6 331.3 526.6 332.2 527.3C333.5 528.2 334.2 528.0 334.4 526.4ZM346.5 527.2C347.6 526.0 345.8 524.4 344.7 525.6C343.9 526.4 344.4 528.0 345.5 528.0C345.7 528.0 346.2 527.7 346.5 527.2ZM310.3 526.7C310.7 525.8 309.7 524.5 308.7 524.5C307.8 524.5 307.3 525.7 307.7 526.8C308.1 527.7 309.9 527.7 310.3 526.7ZM383.3 527.0C383.8 526.1 382.6 525.2 381.9 525.9C381.4 526.4 381.7 527.5 382.5 527.5C382.7 527.5 383.1 527.3 383.3 527.0ZM388.4 524.8C388.7 523.3 387.6 522.6 386.7 523.6C386.0 524.3 385.9 524.6 386.5 525.2C387.3 526.2 388.2 526.0 388.4 524.8ZM327.3 524.7C327.7 523.8 326.7 522.5 325.7 522.5C324.7 522.5 324.3 523.9 325.0 524.8C325.8 525.7 327.0 525.7 327.3 524.7ZM351.8 525.0C352.5 523.9 350.6 522.7 349.7 523.6C348.7 524.5 349.2 525.5 350.5 525.5C351.0 525.5 351.6 525.3 351.8 525.0ZM302.3 524.3C303.1 523.7 303.1 523.5 302.5 522.8C301.7 521.8 301.3 521.8 300.3 522.8C298.7 524.3 300.4 525.7 302.3 524.3ZM315.2 524.3C315.5 523.3 314.8 522.4 313.7 522.6C312.2 522.9 312.1 525.0 313.7 525.0C314.3 525.0 315.0 524.7 315.2 524.3ZM338.9 524.5C339.9 523.9 339.3 522.5 338.1 522.5C337.0 522.5 336.5 523.3 336.9 524.4C337.1 525.1 338.0 525.2 338.9 524.5ZM331.8 520.7C330.5 519.8 329.8 520.0 329.6 521.5C329.3 523.1 330.5 523.7 331.8 522.5C332.7 521.5 332.7 521.4 331.8 520.7ZM393.4 522.3C393.6 521.2 392.7 520.5 391.7 520.8C391.0 521.1 390.8 522.6 391.4 523.2C392.0 523.8 393.2 523.3 393.4 522.3ZM319.2 522.7C320.3 522.3 320.2 520.7 319.2 520.3C317.9 519.8 316.7 521.2 317.5 522.2C318.2 523.1 318.2 523.1 319.2 522.7ZM344.4 521.6C344.5 520.9 344.2 520.5 343.5 520.2C342.0 519.8 341.3 520.9 342.4 522.1C343.4 523.2 344.2 523.0 344.4 521.6ZM356.5 522.2C357.0 521.7 357.0 521.3 356.6 520.9C355.8 520.1 354.5 520.8 354.5 522.0C354.5 523.2 355.6 523.3 356.5 522.2ZM381.0 522.1C381.0 521.0 379.6 520.2 378.8 521.0C378.5 521.3 378.6 521.7 379.0 522.2C379.9 523.3 381.0 523.2 381.0 522.1ZM307.7 521.7C308.2 520.3 308.0 520.0 306.5 520.0C305.7 520.0 305.0 520.2 305.0 520.5C305.0 521.6 305.7 522.5 306.5 522.5C307.0 522.5 307.5 522.1 307.7 521.7ZM295.4 520.6C295.6 519.8 294.1 519.2 293.4 519.9C293.1 520.2 293.0 520.7 293.2 521.0C293.7 521.7 295.1 521.5 295.4 520.6ZM299.9 520.1C300.9 519.4 300.4 517.8 299.1 517.6C297.8 517.4 297.1 518.7 298.0 519.8C298.7 520.6 299.0 520.7 299.9 520.1ZM325.0 519.6C325.0 518.7 324.1 517.5 323.4 517.5C322.8 517.5 321.9 519.5 322.3 520.0C322.8 520.9 325.0 520.6 325.0 519.6ZM337.2 519.0C337.2 517.5 335.2 516.9 334.7 518.2C334.2 519.5 334.9 520.6 336.1 520.4C336.9 520.3 337.2 519.9 337.2 519.0ZM349.4 519.3C349.5 518.8 349.4 518.2 349.1 517.9C348.1 516.9 346.0 518.9 346.8 520.1C347.3 520.9 349.2 520.3 349.4 519.3ZM361.3 519.7C361.5 519.3 361.4 518.7 361.1 518.4C360.4 517.7 358.7 519.1 359.2 520.0C359.7 520.8 361.0 520.6 361.3 519.7ZM385.9 519.6C386.1 518.8 384.6 518.2 383.9 518.9C383.6 519.2 383.5 519.7 383.7 520.0C384.2 520.7 385.6 520.5 385.9 519.6ZM311.7 519.7C312.7 519.3 312.7 518.1 311.7 517.7C310.8 517.3 309.5 518.4 309.8 519.3C310.1 520.1 310.5 520.2 311.7 519.7ZM342.0 516.8C342.0 515.6 340.8 514.7 340.0 515.3C339.3 515.7 339.4 517.9 340.1 518.1C341.2 518.5 342.0 517.9 342.0 516.8ZM378.5 517.5C379.1 516.3 378.8 515.5 377.7 515.5C376.8 515.5 376.3 516.7 376.7 517.8C377.1 518.8 377.9 518.7 378.5 517.5ZM390.9 517.1C391.0 516.3 390.8 516.0 390.1 516.0C388.9 516.0 388.3 516.8 388.7 517.8C389.1 518.9 390.7 518.4 390.9 517.1ZM329.5 517.2C330.6 516.0 328.8 514.4 327.7 515.6C326.9 516.4 327.4 518.0 328.5 518.0C328.7 518.0 329.2 517.7 329.5 517.2ZM353.7 517.3C354.8 516.5 354.4 515.5 353.0 515.5C351.9 515.5 351.3 516.3 351.7 517.3C352.0 518.2 352.5 518.2 353.7 517.3ZM293.3 517.0C293.6 516.4 292.2 514.5 291.4 514.5C290.8 514.5 289.9 516.5 290.3 517.0C290.7 517.7 292.9 517.6 293.3 517.0ZM305.3 516.7C305.6 516.0 304.3 514.6 303.4 514.5C302.6 514.5 302.4 516.0 303.0 516.8C303.8 517.7 305.0 517.7 305.3 516.7ZM317.2 516.3C317.2 515.1 315.6 514.6 315.0 515.5C314.4 516.5 315.0 517.6 316.2 517.4C316.9 517.3 317.2 516.9 317.2 516.3ZM383.5 515.2C384.1 514.6 384.0 514.3 383.4 513.7C382.5 512.8 381.5 513.2 381.5 514.4C381.5 516.1 382.5 516.5 383.5 515.2ZM395.5 515.3C396.2 514.4 395.8 513.5 394.8 513.5C393.9 513.5 393.3 514.4 393.7 515.3C394.0 516.2 394.7 516.2 395.5 515.3ZM309.7 514.7C310.6 513.8 310.2 512.5 308.9 512.5C307.9 512.5 307.2 513.6 307.7 514.8C308.0 515.7 308.7 515.7 309.7 514.7ZM334.8 515.0C335.5 513.9 333.6 512.7 332.7 513.6C331.7 514.5 332.2 515.5 333.5 515.5C334.0 515.5 334.6 515.3 334.8 515.0ZM346.8 514.9C347.3 514.2 345.5 512.8 344.8 513.5C344.2 514.1 344.8 515.5 345.7 515.5C346.1 515.5 346.6 515.2 346.8 514.9ZM358.8 515.0C359.3 514.1 357.6 512.7 356.9 513.4C356.6 513.7 356.5 514.3 356.7 514.7C357.0 515.6 358.3 515.8 358.8 515.0ZM297.5 514.2C298.3 513.2 297.1 511.8 295.8 512.3C294.9 512.7 294.7 514.3 295.6 514.7C296.6 515.1 296.8 515.0 297.5 514.2ZM322.2 513.8C322.2 512.7 320.7 512.1 319.9 512.9C319.0 513.8 319.9 515.1 321.1 514.9C321.9 514.8 322.2 514.4 322.2 513.8ZM285.3 514.0C285.8 513.1 284.6 512.2 283.9 512.9C283.4 513.4 283.7 514.5 284.5 514.5C284.7 514.5 285.1 514.3 285.3 514.0ZM339.2 512.0C339.2 511.4 339.0 510.7 338.6 510.6C337.9 510.4 337.3 511.7 337.7 512.8C338.1 513.9 339.2 513.4 339.2 512.0ZM351.8 511.1C350.9 509.5 349.1 511.1 349.7 512.8C350.0 513.6 350.1 513.6 351.1 512.6C351.7 512.1 352.0 511.4 351.8 511.1ZM363.8 511.1C362.9 509.5 361.1 511.1 361.7 512.8C362.0 513.6 362.1 513.6 363.1 512.6C363.7 512.1 364.0 511.4 363.8 511.1ZM376.2 512.0C376.2 511.2 375.9 510.7 375.4 510.6C374.4 510.4 373.7 511.6 374.2 512.8C374.7 514.0 376.2 513.4 376.2 512.0ZM400.2 512.7C400.7 511.5 400.6 511.0 399.8 511.0C398.9 511.0 398.3 511.8 398.7 512.8C399.1 513.7 399.8 513.7 400.2 512.7ZM315.0 511.4C315.0 510.8 314.6 510.5 314.0 510.5C312.9 510.5 312.3 511.3 312.7 512.2C313.1 513.2 315.0 512.6 315.0 511.4ZM326.7 512.3C327.8 511.5 327.4 510.5 326.0 510.5C324.9 510.5 324.3 511.3 324.7 512.3C325.0 513.2 325.5 513.2 326.7 512.3ZM389.2 511.8C389.2 510.7 387.7 510.1 386.9 510.9C386.0 511.8 386.9 513.1 388.1 512.9C388.9 512.8 389.2 512.4 389.2 511.8ZM290.3 511.7C290.7 510.7 289.5 509.4 288.6 510.0C287.7 510.5 288.3 512.5 289.3 512.5C289.7 512.5 290.2 512.1 290.3 511.7ZM302.8 512.0C303.5 510.9 301.6 509.7 300.7 510.6C299.7 511.5 300.2 512.5 301.5 512.5C302.0 512.5 302.6 512.3 302.8 512.0ZM356.5 510.2C357.1 509.6 357.0 509.3 356.4 508.7C355.5 507.8 354.5 508.2 354.5 509.4C354.5 511.1 355.5 511.5 356.5 510.2ZM381.4 509.8C381.6 508.8 380.1 508.2 379.4 508.9C379.0 509.3 379.0 509.7 379.5 510.2C380.3 511.2 381.2 511.0 381.4 509.8ZM283.2 510.0C283.6 509.4 282.4 507.5 281.6 507.5C280.7 507.5 280.3 508.9 281.0 509.8C281.7 510.6 282.8 510.7 283.2 510.0ZM295.4 508.8C295.2 507.5 293.3 507.1 292.8 508.2C292.7 508.6 292.9 509.3 293.3 509.7C294.3 510.7 295.6 510.1 295.4 508.8ZM307.8 508.1C307.3 507.2 305.2 507.4 304.8 508.2C304.3 509.7 306.0 510.7 307.1 509.6C307.7 509.0 308.0 508.4 307.8 508.1ZM320.4 509.7C320.6 509.1 319.2 507.5 318.4 507.5C317.8 507.5 317.3 508.8 317.7 509.8C318.0 510.7 320.1 510.6 320.4 509.7ZM332.2 509.0C332.2 507.6 330.7 507.0 330.2 508.2C329.7 509.4 330.4 510.6 331.4 510.4C331.9 510.3 332.2 509.8 332.2 509.0ZM344.3 509.7C344.5 509.3 344.4 508.7 344.2 508.5C343.5 507.8 341.7 509.2 342.2 509.9C342.7 510.8 344.0 510.6 344.3 509.7ZM393.9 509.6C394.1 508.8 392.6 508.2 391.9 508.9C391.6 509.2 391.5 509.7 391.7 510.0C392.2 510.7 393.6 510.5 393.9 509.6ZM349.2 507.0C349.2 505.5 348.2 505.1 347.5 506.5C346.8 507.7 347.3 508.6 348.4 508.4C348.9 508.3 349.2 507.8 349.2 507.0ZM361.3 507.8C362.0 506.1 361.1 505.2 359.9 506.4C358.8 507.4 359.0 508.5 360.3 508.5C360.7 508.5 361.2 508.2 361.3 507.8ZM373.5 507.5C374.2 506.2 374.1 506.0 373.0 506.0C371.9 506.0 371.3 506.8 371.7 507.8C372.1 508.8 372.9 508.7 373.5 507.5ZM386.3 507.7C386.7 506.6 385.7 505.6 384.9 506.4C384.3 507.0 384.7 508.5 385.5 508.5C385.8 508.5 386.2 508.1 386.3 507.7ZM398.4 507.6C398.6 506.8 397.1 506.2 396.4 506.9C396.1 507.2 396.0 507.7 396.2 508.0C396.7 508.7 398.1 508.5 398.4 507.6ZM300.5 506.5C300.5 505.3 298.5 504.6 297.9 505.6C297.6 506.0 297.9 506.5 298.6 507.1C299.7 508.1 300.5 507.9 300.5 506.5ZM324.5 507.2C325.0 506.7 325.0 506.3 324.6 505.9C323.8 505.1 322.5 505.8 322.5 507.0C322.5 508.2 323.6 508.3 324.5 507.2ZM336.7 507.3C337.8 506.5 337.4 505.5 336.0 505.5C334.9 505.5 334.3 506.3 334.7 507.3C335.0 508.2 335.5 508.2 336.7 507.3ZM288.0 506.8C288.6 506.0 288.4 504.5 287.6 504.5C286.7 504.6 285.4 506.0 285.7 506.7C286.0 507.7 287.2 507.7 288.0 506.8ZM312.2 506.3C312.2 505.1 311.5 504.8 310.3 505.7C309.1 506.5 309.7 507.6 311.2 507.4C311.8 507.3 312.2 506.9 312.2 506.3ZM366.3 505.2C366.7 504.1 365.7 503.1 364.9 503.9C364.3 504.5 364.7 506.0 365.5 506.0C365.8 506.0 366.2 505.6 366.3 505.2ZM378.5 505.3C379.2 504.4 378.8 503.5 377.8 503.5C376.9 503.5 376.3 504.4 376.7 505.3C377.0 506.2 377.7 506.2 378.5 505.3ZM391.3 505.2C391.7 504.1 390.7 503.1 389.9 503.9C389.3 504.5 389.7 506.0 390.5 506.0C390.8 506.0 391.2 505.6 391.3 505.2ZM403.1 505.4C403.5 504.5 403.0 503.5 402.2 503.5C401.2 503.5 400.8 504.4 401.5 505.3C402.3 506.2 402.8 506.2 403.1 505.4ZM293.4 504.7C293.6 504.1 292.2 502.5 291.4 502.5C290.8 502.5 290.3 503.8 290.7 504.8C291.0 505.7 293.1 505.6 293.4 504.7ZM305.2 504.0C305.2 502.5 303.2 501.9 302.7 503.2C302.2 504.5 302.9 505.6 304.1 505.4C304.9 505.3 305.2 504.9 305.2 504.0ZM317.2 504.0C317.2 502.5 316.2 502.1 315.5 503.5C314.8 504.7 315.3 505.6 316.4 505.4C316.9 505.3 317.2 504.8 317.2 504.0ZM329.8 505.0C330.3 504.1 328.6 502.7 327.9 503.4C327.6 503.7 327.5 504.3 327.7 504.7C328.0 505.6 329.3 505.8 329.8 505.0ZM341.8 505.0C342.3 504.1 340.6 502.7 339.9 503.4C339.6 503.7 339.5 504.3 339.7 504.7C340.0 505.6 341.3 505.8 341.8 505.0ZM354.4 504.6C354.6 503.8 353.1 503.2 352.4 503.9C352.1 504.2 352.0 504.7 352.2 505.0C352.7 505.7 354.1 505.5 354.4 504.6ZM280.3 503.3C280.2 502.9 279.6 502.5 279.0 502.5C277.7 502.5 277.6 504.3 278.9 504.6C280.0 504.9 280.7 504.3 280.3 503.3ZM334.8 501.1C333.9 499.5 332.1 501.1 332.7 502.8C333.0 503.6 333.1 503.6 334.1 502.6C334.7 502.1 335.0 501.4 334.8 501.1ZM346.8 502.0C346.8 500.6 345.2 500.0 344.7 501.2C344.2 502.4 344.9 503.6 345.9 503.4C346.4 503.3 346.8 502.8 346.8 502.0ZM359.2 502.3C359.2 501.2 357.7 500.6 356.9 501.4C356.0 502.3 356.9 503.6 358.1 503.4C358.9 503.3 359.2 502.9 359.2 502.3ZM371.3 502.8C372.0 501.1 371.1 500.2 369.9 501.4C368.8 502.4 369.0 503.5 370.3 503.5C370.7 503.5 371.2 503.2 371.3 502.8ZM383.3 502.7C383.7 501.6 382.7 500.6 381.9 501.4C381.3 502.0 381.7 503.5 382.5 503.5C382.8 503.5 383.2 503.1 383.3 502.7ZM396.2 502.5C396.2 501.6 394.6 501.2 393.9 501.9C393.6 502.2 393.5 502.7 393.7 503.0C394.2 503.8 396.2 503.4 396.2 502.5ZM297.7 502.3C298.8 501.5 298.4 500.5 297.0 500.5C295.9 500.5 295.3 501.3 295.7 502.3C296.0 503.2 296.5 503.2 297.7 502.3ZM309.7 502.3C310.8 501.5 310.4 500.5 309.0 500.5C307.9 500.5 307.3 501.3 307.7 502.3C308.0 503.2 308.5 503.2 309.7 502.3ZM285.3 501.7C285.5 501.3 285.4 500.7 285.1 500.4C284.4 499.7 282.7 501.1 283.2 502.0C283.7 502.8 285.0 502.6 285.3 501.7ZM322.4 501.6C322.6 500.8 321.1 500.2 320.4 500.9C320.1 501.2 320.0 501.7 320.2 502.0C320.7 502.7 322.1 502.5 322.4 501.6ZM326.5 500.2C327.1 499.6 327.0 499.3 326.4 498.7C325.5 497.8 324.5 498.2 324.5 499.4C324.5 501.1 325.5 501.5 326.5 500.2ZM351.5 500.3C352.2 499.4 351.8 498.5 350.8 498.5C349.9 498.5 349.3 499.4 349.7 500.3C350.0 501.2 350.7 501.2 351.5 500.3ZM364.2 499.8C364.2 498.7 362.7 498.1 361.9 498.9C361.0 499.8 361.9 501.1 363.1 500.9C363.9 500.8 364.2 500.4 364.2 499.8ZM376.3 500.2C376.7 499.1 375.7 498.1 374.9 498.9C374.3 499.5 374.7 501.0 375.5 501.0C375.8 501.0 376.2 500.6 376.3 500.2ZM388.3 500.2C388.7 499.1 387.7 498.1 386.9 498.9C386.3 499.5 386.7 501.0 387.5 501.0C387.8 501.0 388.2 500.6 388.3 500.2ZM400.3 500.5C400.8 499.6 399.6 498.7 398.9 499.4C398.4 499.9 398.7 501.0 399.5 501.0C399.7 501.0 400.1 500.8 400.3 500.5ZM278.2 499.0C278.2 498.1 277.9 497.7 277.1 497.6C275.9 497.4 275.2 498.5 275.7 499.8C276.2 501.1 278.2 500.5 278.2 499.0ZM302.3 499.7C302.7 498.6 301.7 497.6 300.9 498.4C300.3 499.0 300.7 500.5 301.5 500.5C301.8 500.5 302.2 500.1 302.3 499.7ZM315.2 499.3C315.2 498.2 313.7 497.6 312.9 498.4C312.0 499.3 312.9 500.6 314.1 500.4C314.9 500.3 315.2 499.9 315.2 499.3ZM339.4 499.6C339.6 498.8 338.1 498.2 337.4 498.9C337.1 499.2 337.0 499.7 337.2 500.0C337.7 500.7 339.1 500.5 339.4 499.6ZM290.2 498.8C290.2 497.3 288.3 497.4 288.1 498.9C287.9 499.9 288.1 500.1 289.1 499.9C289.9 499.8 290.2 499.4 290.2 498.8ZM307.2 497.0C307.2 495.6 306.1 495.1 305.7 496.2C305.3 497.3 305.9 498.6 306.6 498.4C307.0 498.3 307.2 497.6 307.2 497.0ZM319.5 497.5C320.1 496.3 319.8 495.5 318.7 495.5C317.8 495.5 317.3 496.7 317.7 497.8C318.1 498.8 318.9 498.7 319.5 497.5ZM331.2 497.0C331.2 495.6 330.1 495.1 329.7 496.2C329.3 497.3 329.9 498.6 330.6 498.4C331.0 498.3 331.2 497.6 331.2 497.0ZM344.2 497.0C344.2 496.4 344.0 495.7 343.6 495.6C342.9 495.4 342.3 496.7 342.7 497.8C343.1 498.9 344.2 498.4 344.2 497.0ZM356.3 497.7C356.7 496.6 355.7 495.6 354.9 496.4C354.3 497.0 354.7 498.5 355.5 498.5C355.8 498.5 356.2 498.1 356.3 497.7ZM369.4 497.6C369.6 496.8 368.1 496.2 367.4 496.9C367.1 497.2 367.0 497.7 367.2 498.0C367.7 498.7 369.1 498.5 369.4 497.6ZM381.4 497.6C381.6 496.8 380.1 496.2 379.4 496.9C379.1 497.2 379.0 497.7 379.2 498.0C379.7 498.7 381.1 498.5 381.4 497.6ZM393.5 497.5C393.5 496.8 393.2 496.5 392.5 496.5C391.8 496.5 391.5 496.8 391.5 497.5C391.5 498.2 391.8 498.5 392.5 498.5C393.2 498.5 393.5 498.2 393.5 497.5ZM295.4 496.8C295.7 495.3 294.6 494.6 293.7 495.6C293.0 496.3 292.9 496.6 293.5 497.2C294.3 498.2 295.2 498.0 295.4 496.8ZM283.2 496.3C283.2 495.1 282.5 494.8 281.3 495.7C280.1 496.5 280.7 497.6 282.2 497.4C282.8 497.3 283.2 496.9 283.2 496.3ZM386.2 495.2C386.2 494.6 385.9 494.2 385.1 494.1C384.0 493.9 383.5 495.3 384.4 496.2C385.0 496.8 386.2 496.2 386.2 495.2ZM324.5 495.3C325.2 494.4 324.8 493.5 323.5 493.5C323.0 493.5 322.4 493.7 322.2 494.0C321.9 494.6 322.8 496.0 323.5 496.0C323.7 496.0 324.1 495.7 324.5 495.3ZM336.5 494.7C336.5 493.7 335.1 493.2 334.3 494.0C333.9 494.4 334.0 494.7 334.7 495.3C335.8 496.0 336.5 495.8 336.5 494.7ZM349.4 494.8C349.6 493.8 348.1 493.2 347.4 493.9C347.0 494.3 347.0 494.7 347.5 495.2C348.3 496.2 349.2 496.0 349.4 494.8ZM361.5 495.3C362.2 494.4 361.8 493.5 360.8 493.5C359.9 493.5 359.3 494.4 359.7 495.3C360.0 496.2 360.7 496.2 361.5 495.3ZM374.2 495.5C374.4 495.3 374.1 494.7 373.7 494.3C372.6 493.2 371.5 494.1 372.5 495.2C373.2 496.1 373.8 496.2 374.2 495.5ZM275.8 493.1C274.9 491.5 273.1 493.1 273.7 494.8C274.0 495.6 274.1 495.6 275.1 494.6C275.7 494.1 276.0 493.4 275.8 493.1ZM288.2 494.3C288.2 493.2 286.7 492.6 285.9 493.4C285.0 494.3 285.9 495.6 287.1 495.4C287.9 495.3 288.2 494.9 288.2 494.3ZM300.2 494.0C300.2 492.5 299.2 492.1 298.5 493.5C297.8 494.7 298.3 495.6 299.4 495.4C299.9 495.3 300.2 494.8 300.2 494.0ZM312.8 495.0C313.3 494.1 311.6 492.7 310.9 493.4C310.6 493.7 310.5 494.3 310.7 494.7C311.0 495.6 312.3 495.8 312.8 495.0ZM317.2 492.0C317.2 491.4 317.0 490.7 316.6 490.6C315.9 490.4 315.3 491.7 315.7 492.8C316.1 493.9 317.2 493.4 317.2 492.0ZM329.3 492.7C329.5 492.3 329.4 491.7 329.1 491.4C328.4 490.7 326.7 492.1 327.2 493.0C327.7 493.8 329.0 493.6 329.3 492.7ZM354.4 492.6C354.6 491.8 353.1 491.2 352.4 491.9C352.1 492.2 352.0 492.7 352.2 493.0C352.7 493.7 354.1 493.5 354.4 492.6ZM366.5 492.5C366.5 491.8 366.2 491.5 365.5 491.5C364.8 491.5 364.5 491.8 364.5 492.5C364.5 493.2 364.8 493.5 365.5 493.5C366.2 493.5 366.5 493.2 366.5 492.5ZM292.7 492.3C293.8 491.5 293.4 490.5 292.0 490.5C290.9 490.5 290.3 491.3 290.7 492.3C291.0 493.2 291.5 493.2 292.7 492.3ZM305.2 491.8C305.2 490.7 303.7 490.1 302.9 490.9C302.0 491.8 302.9 493.1 304.1 492.9C304.9 492.8 305.2 492.4 305.2 491.8ZM342.0 492.0C342.0 491.3 341.7 491.0 341.0 491.0C340.3 491.0 340.0 491.3 340.0 492.0C340.0 492.7 340.3 493.0 341.0 493.0C341.7 493.0 342.0 492.7 342.0 492.0ZM280.8 491.9C281.3 491.2 279.5 489.8 278.8 490.5C278.2 491.1 278.8 492.5 279.7 492.5C280.1 492.5 280.6 492.2 280.8 491.9ZM321.7 490.7C322.8 489.7 322.5 488.8 321.1 488.6C319.9 488.4 319.2 489.5 319.7 490.8C320.1 491.7 320.7 491.7 321.7 490.7ZM334.0 490.0C334.0 488.8 332.7 488.1 331.9 488.9C331.1 489.7 331.8 491.0 333.0 491.0C333.7 491.0 334.0 490.7 334.0 490.0ZM359.3 490.2C359.7 489.1 358.7 488.1 357.9 488.9C357.3 489.5 357.7 491.0 358.5 491.0C358.8 491.0 359.2 490.6 359.3 490.2ZM273.2 489.0C273.2 488.1 272.9 487.7 272.1 487.6C270.9 487.4 270.5 488.8 271.6 489.9C272.5 490.8 273.2 490.3 273.2 489.0ZM285.2 489.0C285.2 488.4 285.0 487.7 284.6 487.6C283.9 487.4 283.3 488.7 283.7 489.8C284.1 490.9 285.2 490.4 285.2 489.0ZM298.3 489.9C298.6 489.4 297.3 488.0 296.4 488.0C295.9 488.0 295.9 489.7 296.3 490.2C296.9 490.7 297.9 490.6 298.3 489.9ZM310.2 489.0C310.2 487.6 308.7 487.0 308.2 488.2C307.7 489.4 308.4 490.6 309.4 490.4C309.9 490.3 310.2 489.8 310.2 489.0ZM346.9 489.6C347.1 488.8 345.6 488.2 344.9 488.9C344.6 489.2 344.5 489.7 344.7 490.0C345.2 490.7 346.6 490.5 346.9 489.6ZM302.8 486.1C301.9 484.5 300.1 486.1 300.7 487.8C301.0 488.6 301.1 488.6 302.1 487.6C302.7 487.1 303.0 486.4 302.8 486.1ZM314.8 487.0C314.8 486.2 314.4 485.7 313.9 485.6C312.9 485.4 312.2 486.6 312.7 487.8C313.2 489.0 314.8 488.4 314.8 487.0ZM326.9 487.6C327.1 486.8 325.6 486.2 324.9 486.9C324.6 487.2 324.5 487.7 324.7 488.0C325.2 488.7 326.6 488.5 326.9 487.6ZM339.4 487.6C339.6 486.8 338.1 486.2 337.4 486.9C337.1 487.2 337.0 487.7 337.2 488.0C337.7 488.7 339.1 488.5 339.4 487.6ZM278.3 486.7C278.5 486.3 278.4 485.7 278.2 485.5C277.5 484.8 275.7 486.2 276.2 486.9C276.7 487.8 278.0 487.6 278.3 486.7ZM290.5 486.5C290.5 485.8 290.2 485.5 289.5 485.5C288.8 485.5 288.5 485.8 288.5 486.5C288.5 487.2 288.8 487.5 289.5 487.5C290.2 487.5 290.5 487.2 290.5 486.5ZM331.5 485.4C332.3 484.1 331.5 483.3 330.3 484.2C329.7 484.6 329.5 485.2 329.7 485.7C330.1 486.8 330.9 486.7 331.5 485.4ZM343.9 485.1C344.0 484.3 343.8 484.0 343.1 484.0C341.9 484.0 341.3 484.8 341.7 485.8C342.1 486.9 343.7 486.4 343.9 485.1ZM271.3 484.9C271.6 484.4 270.3 483.0 269.4 483.0C268.8 483.0 268.9 484.2 269.6 484.9C270.4 485.7 270.8 485.7 271.3 484.9ZM283.2 484.0C283.2 483.2 282.9 482.7 282.4 482.6C281.4 482.4 280.7 483.6 281.2 484.8C281.7 486.0 283.2 485.4 283.2 484.0ZM295.2 484.0C295.2 482.5 294.4 482.2 293.6 483.5C292.9 484.7 293.2 485.6 294.4 485.4C294.9 485.3 295.2 484.8 295.2 484.0ZM307.9 484.6C308.1 483.8 306.6 483.2 305.9 483.9C305.6 484.2 305.5 484.7 305.7 485.0C306.2 485.7 307.6 485.5 307.9 484.6ZM276.0 482.0C276.0 480.8 274.7 480.1 273.8 481.0C273.4 481.4 273.5 481.7 274.2 482.3C275.5 483.3 276.0 483.2 276.0 482.0ZM288.2 482.5C288.4 482.3 288.1 481.7 287.7 481.3C286.6 480.2 285.5 481.1 286.5 482.2C287.2 483.1 287.8 483.2 288.2 482.5ZM300.4 481.8C300.6 480.8 299.1 480.2 298.4 480.9C298.0 481.3 298.0 481.7 298.5 482.2C299.3 483.2 300.2 483.0 300.4 481.8ZM709.0 478.6C709.0 475.0 706.3 472.3 699.1 468.8C697.3 467.9 697.4 450.5 699.1 450.5C699.8 450.5 700.5 450.7 700.8 450.9C701.7 451.7 707.9 452.5 709.1 452.0C709.7 451.8 711.1 451.4 712.1 451.3C713.1 451.1 714.2 450.6 714.5 450.2C714.8 449.8 715.4 449.5 715.7 449.5C717.9 449.5 722.5 442.4 723.7 437.2C724.7 432.6 724.8 416.8 723.9 414.9C722.9 413.0 721.8 411.8 720.6 411.1C717.4 409.3 716.6 411.6 716.6 421.8C716.6 436.7 713.4 441.8 704.0 441.6C700.7 441.6 699.6 441.3 696.9 439.9C696.4 439.7 695.7 439.5 695.4 439.5C695.0 439.5 694.3 439.1 693.7 438.6C693.2 438.1 692.0 437.2 691.0 436.5C687.5 434.0 679.5 425.5 679.5 424.2C679.5 424.0 678.8 422.9 678.0 421.7C677.2 420.5 676.5 419.3 676.5 419.2C676.5 418.9 675.6 416.8 674.3 413.8C673.9 412.9 673.3 411.0 673.0 409.5C672.7 408.0 672.2 406.0 671.9 405.1C671.7 404.2 671.4 399.5 671.4 394.6C671.4 383.0 668.7 377.4 664.5 380.5C662.3 382.1 663.6 403.9 666.4 412.2C667.8 416.5 672.7 426.6 673.8 427.5C674.2 427.9 674.5 428.3 674.5 428.6C674.5 429.9 684.2 440.7 688.2 443.9C689.6 445.0 689.6 445.0 689.7 454.0C689.8 464.2 690.0 463.8 685.8 461.0C682.2 458.7 681.0 458.3 679.9 459.3C677.3 461.7 679.8 466.2 685.6 469.4C689.4 471.5 689.8 471.8 690.0 472.0C690.1 472.1 691.1 472.7 692.2 473.3C694.8 474.6 696.7 475.7 697.0 476.0C697.1 476.1 697.9 476.6 698.8 477.0C699.6 477.4 701.2 478.4 702.4 479.2C706.4 481.8 709.0 481.6 709.0 478.6ZM280.3 479.7C280.7 478.6 279.7 477.6 278.9 478.4C278.3 479.0 278.7 480.5 279.5 480.5C279.8 480.5 280.2 480.1 280.3 479.7ZM293.4 479.6C293.6 478.8 292.1 478.2 291.4 478.9C291.1 479.2 291.0 479.7 291.2 480.0C291.7 480.7 293.1 480.5 293.4 479.6ZM268.2 478.0C268.1 477.7 267.7 477.5 267.5 477.5C266.9 477.5 266.8 479.2 267.3 479.7C267.8 480.2 268.6 478.6 268.2 478.0ZM285.5 477.5C286.1 476.3 285.8 475.5 284.7 475.5C283.8 475.5 283.3 476.7 283.7 477.8C284.1 478.8 284.9 478.7 285.5 477.5ZM290.3 475.0C290.8 474.1 289.6 473.2 288.9 473.9C288.4 474.4 288.7 475.5 289.5 475.5C289.7 475.5 290.1 475.3 290.3 475.0ZM316.7 447.0C319.4 445.7 322.0 444.3 322.4 443.9C322.9 443.5 324.4 442.7 325.8 442.0C327.1 441.3 329.1 440.2 330.2 439.5C331.4 438.9 333.9 437.4 336.0 436.4C338.0 435.3 340.0 434.2 340.3 433.9C340.7 433.6 342.7 432.5 344.9 431.4C347.0 430.3 349.1 429.1 349.5 428.8C349.9 428.4 351.1 427.8 352.2 427.5C356.8 426.0 356.5 428.1 356.4 396.2C356.2 367.9 356.2 367.9 355.0 367.0C353.2 365.6 350.3 366.4 345.5 369.6C344.5 370.2 342.6 371.3 341.2 372.0C339.9 372.7 337.9 373.8 336.8 374.5C335.6 375.1 333.1 376.6 331.0 377.6C328.9 378.7 326.9 379.9 326.5 380.2C326.1 380.5 324.6 381.3 323.2 382.0C321.9 382.7 319.9 383.8 318.8 384.5C315.7 386.4 312.4 388.0 311.6 388.0C311.2 388.0 310.2 388.7 309.5 389.6C308.0 391.1 308.0 391.1 308.0 418.7C308.0 449.1 308.0 448.5 311.8 449.5C311.8 449.5 314.1 448.4 316.7 447.0ZM392.6 437.9C393.8 437.3 394.8 436.6 394.9 436.4C395.0 436.2 395.3 436.0 395.6 436.0C395.9 436.0 396.7 435.6 397.4 435.1C398.2 434.5 399.6 433.6 400.6 433.1C401.7 432.5 403.3 431.5 404.4 430.9C405.4 430.4 406.8 429.5 407.6 428.9C408.3 428.4 409.1 428.0 409.2 428.0C409.4 428.0 410.6 427.3 411.8 426.5C412.9 425.7 414.1 425.0 414.2 425.0C414.4 425.0 415.6 424.3 416.8 423.5C417.9 422.7 419.1 422.0 419.3 422.0C419.4 422.0 420.2 421.6 420.9 421.1C421.7 420.5 423.1 419.6 424.1 419.1C425.2 418.5 426.8 417.6 427.8 417.0C428.7 416.4 430.3 415.5 431.4 414.9C432.4 414.4 433.8 413.5 434.6 412.9C435.3 412.4 436.1 412.0 436.2 412.0C436.4 412.0 437.6 411.3 438.8 410.5C439.9 409.7 441.1 409.0 441.2 409.0C441.4 409.0 442.6 408.3 443.8 407.5C444.9 406.7 446.1 406.0 446.3 406.0C446.4 406.0 447.2 405.6 447.9 405.1C449.2 404.2 450.0 403.7 454.9 400.9C455.9 400.4 457.0 399.7 457.2 399.5C457.5 399.3 458.6 398.6 459.6 398.1C464.5 395.3 465.3 394.8 466.6 393.9C467.3 393.4 468.1 393.0 468.2 393.0C468.4 393.0 469.6 392.3 470.8 391.5C471.9 390.7 473.1 390.0 473.2 390.0C473.4 390.0 474.6 389.3 475.8 388.5C476.9 387.7 478.1 387.0 478.3 387.0C478.4 387.0 479.2 386.6 479.9 386.1C481.2 385.2 482.0 384.7 486.9 381.9C487.9 381.4 489.0 380.7 489.2 380.5C489.5 380.3 490.6 379.6 491.6 379.1C496.5 376.3 497.3 375.8 498.6 374.9C499.3 374.4 500.1 374.0 500.2 374.0C500.4 374.0 501.6 373.3 502.8 372.5C503.9 371.7 505.1 371.0 505.2 371.0C505.4 371.0 506.6 370.3 507.7 369.5C508.9 368.7 510.1 368.0 510.3 368.0C510.4 368.0 511.2 367.6 511.9 367.1C512.7 366.5 514.1 365.6 515.1 365.1C516.2 364.5 517.8 363.6 518.8 363.0C519.7 362.4 521.3 361.5 522.4 360.9C523.4 360.4 524.8 359.5 525.6 358.9C526.3 358.4 527.1 358.0 527.2 358.0C527.4 358.0 528.6 357.3 529.8 356.5C530.9 355.7 532.1 355.0 532.2 355.0C532.4 355.0 533.6 354.3 534.8 353.5C535.9 352.7 537.1 352.0 537.3 352.0C537.4 352.0 538.2 351.6 538.9 351.1C539.7 350.5 541.1 349.6 542.1 349.1C543.2 348.5 544.8 347.5 545.9 346.9C546.9 346.4 548.3 345.5 549.0 345.0C549.7 344.6 550.9 343.9 551.7 343.5C555.8 341.4 560.3 335.8 562.2 330.2C563.7 326.0 564.4 320.3 563.6 319.8C563.3 319.6 563.0 319.0 563.0 318.6C563.0 314.8 555.7 313.4 551.4 316.4C550.1 317.3 548.9 318.0 548.8 318.0C548.6 318.0 547.5 318.6 546.3 319.4C545.2 320.2 543.5 321.2 542.6 321.5C541.7 321.9 541.0 322.4 541.0 322.6C541.0 322.8 540.8 323.0 540.5 323.0C540.2 323.0 539.3 323.4 538.6 323.9C537.8 324.5 536.4 325.4 535.4 325.9C534.3 326.5 532.7 327.5 531.6 328.1C530.6 328.6 529.2 329.5 528.4 330.1C527.7 330.6 526.9 331.0 526.8 331.0C526.6 331.0 525.4 331.7 524.2 332.5C523.1 333.3 521.9 334.0 521.8 334.0C521.6 334.0 520.4 334.7 519.2 335.5C518.1 336.3 516.9 337.0 516.8 337.0C516.6 337.0 515.5 337.6 514.3 338.4C513.2 339.2 511.6 340.1 510.8 340.5C509.9 340.9 509.1 341.4 509.0 341.5C508.8 341.7 508.4 342.0 504.6 344.1C503.6 344.7 502.2 345.5 501.4 346.1C500.7 346.6 499.9 347.0 499.8 347.0C499.6 347.0 498.4 347.7 497.2 348.5C496.1 349.3 494.9 350.0 494.7 350.0C494.6 350.0 493.4 350.7 492.2 351.5C491.1 352.3 489.9 353.0 489.7 353.0C489.6 353.0 488.8 353.4 488.1 353.9C486.8 354.8 486.0 355.3 481.1 358.1C480.1 358.6 479.0 359.3 478.8 359.5C478.5 359.7 477.4 360.4 476.4 360.9C471.5 363.7 470.7 364.2 469.4 365.1C468.7 365.6 467.9 366.0 467.8 366.0C467.6 366.0 466.4 366.7 465.2 367.5C464.1 368.3 462.9 369.0 462.8 369.0C462.6 369.0 461.4 369.7 460.2 370.5C459.1 371.3 457.9 372.0 457.7 372.0C457.6 372.0 456.8 372.4 456.1 372.9C455.3 373.5 453.9 374.4 452.9 374.9C451.8 375.5 450.2 376.4 449.2 377.0C448.3 377.6 446.7 378.5 445.6 379.1C444.6 379.6 443.2 380.5 442.4 381.1C441.7 381.6 440.9 382.0 440.8 382.0C440.6 382.0 439.4 382.7 438.2 383.5C437.1 384.3 435.9 385.0 435.8 385.0C435.6 385.0 434.4 385.7 433.2 386.5C432.1 387.3 430.9 388.0 430.7 388.0C430.6 388.0 429.8 388.4 429.1 388.9C427.8 389.8 427.0 390.3 422.1 393.1C421.1 393.6 420.0 394.3 419.8 394.5C419.5 394.7 418.4 395.4 417.4 395.9C412.5 398.7 411.7 399.2 410.4 400.1C409.7 400.6 408.9 401.0 408.8 401.0C408.6 401.0 407.4 401.7 406.2 402.5C405.1 403.3 403.9 404.0 403.8 404.0C403.6 404.0 402.4 404.7 401.2 405.5C400.1 406.3 398.9 407.0 398.8 407.0C398.6 407.0 397.4 407.7 396.2 408.5C395.1 409.3 393.8 410.0 393.6 410.0C392.8 410.0 386.5 416.0 385.9 417.2C385.7 417.8 385.1 418.9 384.6 419.8C378.0 430.8 383.2 442.7 392.6 437.9ZM708.1 431.8C712.2 427.7 712.2 427.7 712.3 402.0C712.4 389.0 712.2 378.9 711.9 377.0C711.3 372.8 709.0 365.5 708.4 365.5C708.1 365.5 708.0 365.2 708.2 364.7C708.4 364.3 708.2 363.8 707.7 363.7C707.3 363.5 707.1 363.1 707.2 362.7C707.3 362.3 707.0 361.8 706.5 361.5C705.9 361.2 705.5 360.7 705.5 360.4C705.5 359.8 703.4 357.3 700.6 354.2C697.5 351.0 692.3 347.5 690.5 347.5C690.0 347.5 689.4 347.3 689.2 347.0C688.7 346.1 684.1 346.4 682.1 347.6C678.7 349.5 676.9 351.9 676.0 355.9C675.4 359.2 675.3 401.8 676.0 404.8C676.3 406.2 676.7 407.8 676.8 408.4C676.9 409.0 677.2 410.0 677.5 410.7C677.8 411.4 677.9 412.0 677.7 412.0C677.1 412.0 682.2 420.8 684.4 423.6C687.9 428.1 694.7 433.5 696.7 433.5C697.1 433.5 697.6 433.7 697.8 434.0C697.9 434.3 699.7 434.5 701.7 434.5C705.4 434.5 705.4 434.5 708.1 431.8Z"/><path fill="#eee" fill-rule="evenodd" d="M508.8 695.5C508.2 695.3 500.8 695.0 492.2 694.8C483.7 694.6 475.3 694.2 473.5 694.0C469.8 693.4 467.7 693.2 456.9 692.5C452.5 692.3 448.7 691.9 448.4 691.7C448.1 691.5 444.3 691.0 440.0 690.7C435.7 690.3 431.6 689.8 430.9 689.6C430.3 689.3 427.5 688.9 424.7 688.7C422.0 688.5 419.0 688.1 418.0 687.7C417.0 687.4 414.6 687.0 412.7 686.8C410.7 686.6 408.4 686.2 407.7 685.9C406.9 685.6 405.9 685.3 405.5 685.2C401.4 684.6 398.3 683.9 397.8 683.5C397.4 683.2 396.9 683.0 396.7 683.1C395.9 683.3 392.2 682.4 391.2 681.8C390.7 681.4 389.3 681.0 388.2 680.8C387.0 680.6 385.7 680.1 385.2 679.7C384.7 679.3 383.9 679.0 383.5 679.0C379.5 678.9 371.5 672.4 371.2 669.0C370.7 663.8 378.8 657.3 388.5 655.1C389.7 654.8 392.8 654.0 395.2 653.2C397.7 652.5 401.4 651.6 403.5 651.3C405.6 650.9 407.8 650.4 408.5 650.1C409.2 649.8 411.4 649.4 413.3 649.2C415.2 649.0 417.2 648.7 417.7 648.4C418.1 648.1 421.5 647.6 425.2 647.2C428.8 646.9 432.8 646.3 434.0 646.1C435.2 645.8 438.8 645.4 442.0 645.2C445.2 645.0 448.3 644.6 449.0 644.4C449.7 644.1 455.3 643.6 461.5 643.2C467.7 642.8 474.1 642.3 475.6 642.1C477.2 641.8 486.0 641.4 495.1 641.3C504.3 641.1 513.3 640.7 515.2 640.5C519.7 639.9 559.6 639.9 564.2 640.5C566.2 640.7 574.8 641.1 583.5 641.3C597.6 641.6 602.9 641.9 607.8 642.6C608.6 642.8 613.0 643.0 617.5 643.2C622.0 643.4 626.9 643.8 628.2 644.1C630.8 644.7 631.2 644.7 639.0 645.2C641.6 645.4 644.9 645.9 646.2 646.3C647.6 646.6 651.3 647.2 654.4 647.4C657.5 647.7 660.3 648.1 660.6 648.4C661.0 648.7 663.2 649.0 665.6 649.2C667.9 649.4 670.4 649.9 671.1 650.2C671.8 650.6 673.8 651.1 675.6 651.2C677.3 651.4 679.4 651.9 680.2 652.3C681.1 652.6 682.8 653.1 684.0 653.3C685.2 653.5 686.8 653.9 687.5 654.2C688.2 654.6 689.7 655.0 690.8 655.2C692.0 655.4 693.3 655.9 693.8 656.3C694.3 656.7 695.1 657.0 695.4 657.0C699.4 657.1 708.5 664.6 708.5 667.8C708.5 672.3 700.2 678.5 691.2 680.7C689.8 681.0 688.4 681.5 688.0 681.8C687.0 682.4 681.0 683.9 676.5 684.7C674.4 685.1 672.2 685.6 671.5 685.9C670.8 686.2 668.6 686.5 666.5 686.8C664.4 687.0 662.2 687.3 661.5 687.6C660.8 687.9 657.7 688.4 654.5 688.8C651.3 689.1 647.5 689.7 646.0 690.0C644.5 690.2 640.7 690.7 637.5 690.9C634.3 691.2 630.6 691.7 629.2 692.0C627.9 692.2 622.6 692.7 617.5 693.0C612.4 693.3 606.7 693.7 604.8 694.0C602.8 694.2 595.0 694.6 587.2 694.8C579.5 694.9 572.4 695.3 571.4 695.5C569.0 696.0 510.1 696.0 508.8 695.5Z"/></svg>`;
window.openPersonalInfo = function(){
  openSheet('Personal Information', `
    <div class="ck-pi-art" aria-hidden="true">${CK_PW_ART}</div>
    <div class="ck-pi-card">
      <button class="ck-pi-row" type="button" onclick="openWalletSheet()"><span class="ck-pi-ic"><svg viewBox="0 0 60 54" width="21.7" height="19.5" aria-hidden="true"><rect x="11" y="11" width="43.5" height="32" rx="4" fill="#8056f8"/><rect x="4" y="17" width="44" height="32" rx="4" fill="#f56b2c"/><rect x="4" y="24" width="44" height="4.6" fill="#fff5e7"/><rect x="8" y="37" width="8.4" height="6" rx=".7" fill="#fff5e7"/></svg></span><b>Bind Wallet Card</b>${CK_MENU_ICONS.chev}</button>
      <button class="ck-pi-row" type="button" onclick="openChangeLoginPasswordSheet()"><span class="ck-pi-ic"><svg viewBox="0 0 60 74" width="21.7" height="26.7" aria-hidden="true"><path fill="#54ba92" fill-rule="evenodd" d="M8.7 66.8C8.2 66.7 8.2 67.5 8.2 51.3C8.2 36.4 8.2 36.4 8.5 36.2C8.7 36.0 8.8 36.0 10.5 35.9C12.5 35.9 12.8 35.9 13.3 35.6C13.9 35.2 13.9 35.1 13.9 29.7C13.9 25.8 13.9 24.6 14.1 24.1C14.1 23.7 14.2 23.3 14.2 23.0C14.2 22.5 14.3 22.3 14.7 21.9C14.9 21.7 14.9 21.5 15.0 21.0C15.0 19.8 15.2 19.3 16.1 18.3C16.6 17.8 17.0 17.3 17.1 17.1C17.4 16.7 19.7 14.4 20.1 14.1C20.3 14.1 20.6 13.8 20.8 13.6C21.0 13.5 21.3 13.2 21.6 13.1C21.8 13.1 22.2 12.8 22.5 12.6C22.9 12.3 23.1 12.3 23.8 12.2C24.6 12.1 24.8 12.1 25.2 11.8C25.7 11.5 25.7 11.5 26.5 11.5C27.1 11.6 27.3 11.6 27.9 11.4C29.0 11.1 30.6 11.1 31.4 11.5C31.9 11.8 32.3 11.9 32.9 11.9C33.9 12.0 34.7 12.3 35.2 12.7C35.4 12.9 35.8 13.1 36.2 13.2C36.5 13.3 37.0 13.5 37.2 13.7C37.5 13.9 38.1 14.3 38.5 14.6C39.4 15.1 40.6 16.2 40.9 16.7C41.0 16.9 41.2 17.2 41.4 17.4C41.5 17.7 41.8 18.0 41.9 18.2C41.9 18.4 42.2 18.7 42.3 18.9C42.5 19.1 42.8 19.5 42.9 20.0C43.0 20.3 43.3 21.0 43.5 21.4C43.8 22.1 43.8 22.4 43.9 23.3C43.9 24.0 44.0 24.5 44.2 24.8C44.4 25.3 44.4 25.5 44.5 30.3C44.5 33.1 44.6 35.4 44.6 35.5C44.8 35.8 45.3 35.9 47.4 35.9C49.7 36.0 49.7 36.0 49.8 36.7C49.9 37.4 49.9 66.0 49.8 66.4C49.7 66.6 49.6 66.7 49.4 66.8C49.1 66.9 9.3 66.9 8.7 66.8ZM33.8 61.7C34.3 61.2 34.2 60.1 33.4 57.9C33.3 57.7 33.2 57.1 33.2 56.4C33.1 55.5 33.1 55.3 32.9 55.0C32.5 54.5 32.5 54.3 32.5 53.9C32.6 53.6 32.5 53.3 32.3 52.9C32.0 52.2 32.1 51.6 32.4 51.2C33.6 49.7 34.1 48.5 34.1 46.7C34.1 46.0 34.1 45.3 34.0 45.2C33.8 44.7 32.2 43.1 31.7 42.9C31.5 42.8 31.1 42.6 31.0 42.4C30.6 42.1 30.3 42.0 29.1 42.1C28.3 42.2 28.0 42.2 27.7 42.4C27.5 42.5 27.1 42.7 26.8 42.8C26.3 43.0 26.1 43.1 25.9 43.5C25.7 43.8 25.2 44.4 24.8 44.7L24.1 45.4L24.1 46.6C24.1 47.7 24.1 47.8 24.4 48.4C24.6 48.8 24.8 49.2 24.8 49.5C24.9 49.7 25.2 50.2 25.4 50.5C26.1 51.5 26.2 51.8 26.0 52.8C25.9 53.2 25.8 53.8 25.8 54.1C25.8 54.4 25.7 54.9 25.5 55.4C25.0 56.5 24.9 57.0 24.8 58.0C24.8 58.6 24.7 59.1 24.5 59.4C24.0 60.4 24.0 60.9 24.6 61.4C25.0 61.9 25.2 61.9 29.4 61.9C33.5 61.9 33.5 61.9 33.8 61.7ZM36.8 35.7C37.2 35.3 37.2 34.7 37.2 29.4C37.1 24.3 37.1 24.1 36.8 23.8C36.5 23.5 36.3 23.1 36.2 22.6C36.1 22.3 35.9 21.9 35.7 21.7C35.5 21.4 35.2 21.0 35.1 20.8C34.7 20.2 34.5 20.1 33.8 19.9C33.4 19.8 33.1 19.6 32.9 19.4C32.4 19.0 31.9 18.8 31.2 18.8C30.8 18.8 30.3 18.7 29.9 18.6C29.2 18.4 28.9 18.3 28.2 18.6C27.9 18.7 27.3 18.8 26.9 18.8C25.8 18.9 25.5 19.0 25.2 19.4C25.1 19.5 24.7 19.7 24.4 19.9C23.6 20.3 23.1 20.8 22.8 21.4C22.6 21.9 22.3 22.2 21.8 22.7C21.0 23.5 21.0 23.3 20.9 29.8C20.9 34.9 20.9 35.2 21.2 35.6C21.4 35.9 21.4 35.9 29.0 35.9C36.4 35.9 36.6 35.9 36.8 35.7Z"/></svg></span><b>Change Password</b>${CK_MENU_ICONS.chev}</button>
    </div>`);
  $('sheetBg').classList.add('ck-pi-page');
};
// Rules: one card per article; "About us" shows the text the owner wrote in Admin > Settings.
window.openRulesPage = function(){
  openSheet('Rules', `
    <button class="ck-rule" type="button" onclick="openAboutText()">
      <span class="ck-rule-img${STATE.rulesHero ? ' has-img' : ''}"${STATE.rulesHero ? ` style="background-image:url('${esc(STATE.rulesHero)}')"` : ''}></span>
      <span class="ck-rule-lbl">ABOUT US</span>
    </button>
    <div class="ck-about ck-about-inline" id="rulesAboutText" style="display:none"></div>`);
  $('sheetBg').classList.add('ck-rules-page');
  // The words the owner wrote show right here under the picture (painted from what the app holds, then again from a fresh copy of the settings).
  const paint = () => {
    const text = String((STATE.settings || {}).aboutText || '').trim(), el = $('rulesAboutText');
    if (!el) return;
    el.innerHTML = esc(text).replace(/\n/g, '<br>'); el.style.display = text ? '' : 'none';
  };
  paint();
  api('/public/settings').then(r => { if (r && r.status === 'success' && r.settings) { STATE.settings = Object.assign({}, STATE.settings || {}, r.settings); paint(); } }).catch(() => {});
};
window.openAboutText = function(){
  // The words are painted from what the app holds at once, then again from a fresh copy of the settings: the copy in memory can be older than what the owner just saved.
  const paint = () => {
    const text = String((STATE.settings || {}).aboutText || '').trim(), el = document.querySelector('.ck-about');
    if (el) el.innerHTML = text ? esc(text).replace(/\n/g, '<br>') : 'Nothing has been written here yet.';
  };
  openSheet('About us', '<div class="ck-about"></div>');
  $('sheetBg').classList.add('ck-rules-page');
  paint();
  api('/public/settings').then(r => { if (r && r.status === 'success' && r.settings) { STATE.settings = Object.assign({}, STATE.settings || {}, r.settings); paint(); } }).catch(() => {});
};
// "+256 742 730 382" -- the shape the mockups show, from whatever the
// server stored (0742730382 / 256742730382 / +256742730382 all normalise).
// The dialling code is the region's; the 3-3-3 grouping is applied only to
// a 9-digit local number, so a country with a different length gets its
// digits printed whole rather than half-grouped.
function formatPhoneDisplay(phone){
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (/^\+/.test(String(phone)) && String(phone).indexOf('+' + dial()) !== 0) {
    const c = ACCOUNT_COUNTRIES.find(function(x){ return d.indexOf(x.dial) === 0; });
    if (c) return '+' + c.dial + ' ' + d.slice(c.dial.length);
  }
  const dc = dial();
  if (d.slice(0, dc.length) === dc) d = d.slice(dc.length);
  d = d.replace(/^0+/, '');
  const groups = d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : d;
  return dialPlus() + ' ' + groups;
}

// Short names the Wallet page shows ("MTN", "Airtel"); the server still gets the full provider name.
function walShort(n){ n = String(n || ''); return n === 'MTN Mobile Money' ? 'MTN' : n === 'Airtel Money' ? 'Airtel' : n; }
function isCryptoNetwork(n){ return n === 'USDT TRC20' || n === 'USDT BEP20'; }
// USDT wallets are offered once the owner has set a USDT rate (a member who already saved one keeps seeing it).
function walCryptoOn(){ return Number((STATE.settings || {}).usdtRate) > 0 || isCryptoNetwork((currentWallet() || {}).network); }
function walProviders(){
  // Members of another country have no MTN, Airtel or bank: a Manual Pay account (the owner pays it by hand) or a USDT wallet.
  if (isForeign()) return ['Manual Pay'].concat(walCryptoOn() ? ['USDT TRC20', 'USDT BEP20'] : []);
  return ['MTN Mobile Money', 'Airtel Money'].concat(walCryptoOn() ? ['USDT TRC20', 'USDT BEP20'] : [], STATE.supportedBanks || []).sort((x, y) => walShort(x).localeCompare(walShort(y))); }
function walFull(label){
  const t = String(label || '').trim().toLowerCase();
  if (!t) return '';
  return walProviders().find(p => p.toLowerCase() === t || walShort(p).toLowerCase() === t) || '';
}
function walNetwork(){ const inp = $('walProvider'); return inp ? (inp.dataset.network || walFull(inp.value)) : ''; }
window.openWalletSheet = async function(){
  openSheet('Wallet', '');
  renderWalletSheet();
  { const h2 = document.querySelector('#sheetBg .sheet-head h2'); if (h2) h2.textContent = 'Bind Wallet Address'; }
  $('sheetBg').classList.add('ck-bind-page');
  // The provider list only widens once the bank list lands; the form is never repainted under the member's finger.
  // An empty answer (the bank list could not be fetched) is not kept, so the next visit asks again.
  if (!(STATE.supportedBanks && STATE.supportedBanks.length)) {
    api('/bank/supported-banks').then(br => {
      if (br.status === 'success' && Array.isArray(br.banks) && br.banks.length) STATE.supportedBanks = br.banks;
      const list = $('walProviderList');
      if (_openSheetTitle === 'Wallet' && list) list.innerHTML = walProviderOptionsHtml();
    }).catch(() => {});
  }
  const r = await api('/bank/list');
  if (r.status === 'success') STATE.bankAccounts = r.accounts;
  else if (!Array.isArray(STATE.bankAccounts)) STATE.bankAccounts = [];
  if (_openSheetTitle === 'Wallet') paintWalletParts();
};
function currentWallet(){ return (STATE.bankAccounts || [])[0] || null; }
// The only two mobile-money names this app has ever offered -- anything
// else in a `network` field is a bank name, validated as real (against
// MarzPay's own live list) at the moment it was bound. No client-side list
// membership check needed to tell the two apart; this one distinction is
// definitional, not a lookup.
function isMobileMoneyNetwork(network){ return network === 'MTN Mobile Money' || network === 'Airtel Money'; }
function maskedTail(phone){
  if (/^(T[1-9A-HJ-NP-Za-km-z]{33}|0x[0-9a-fA-F]{40})$/.test(String(phone || ''))) return String(phone).slice(0, 4) + '…' + String(phone).slice(-4);
  const d = String(phone || '').replace(/\D/g, '');
  return d ? '****' + d.slice(-4) : '****';
}
var CK_CHIP = '<svg viewBox="0 0 44 36" aria-hidden="true"><rect x="1.2" y="1.2" width="41.6" height="33.6" rx="7" fill="#ffc107" stroke="#1a1a1a" stroke-width="1.8"/><path d="M1.2 12.5h12.5M1.2 23.5h12.5M30.3 12.5h12.5M30.3 23.5h12.5" stroke="#1a1a1a" stroke-width="1.8"/><rect x="13.7" y="4.5" width="16.6" height="27" rx="8" fill="none" stroke="#1a1a1a" stroke-width="1.8"/><path d="M13.7 18h16.6" stroke="#1a1a1a" stroke-width="1.8"/></svg>';
function vWalletCardHtml(w){
  return `<div class="ck-bcard">
    <span class="ck-chip" aria-hidden="true">${CK_CHIP}</span>
    <div class="ck-bcard-w">${w ? esc(walShort(w.network)) : ''}</div>
    <div class="ck-bcard-a"${w && String(walletDestDisplay(w)).length > 22 ? ' style="font-size:12.5px;line-height:18px;word-break:break-all"' : ''}>${w ? esc(walletDestDisplay(w)) : ''}</div>
    <div class="ck-bcard-n">Real Name : ${w ? esc(String(w.holder || '')) : ''}</div>
  </div>`;
}
function walletCardHtml(w){ return vWalletCardHtml(w); }
function walletLocalPhone(phone){
  let d = String(phone || '').replace(/\D/g, '');
  const dc = dial();
  if (d.slice(0, dc.length) === dc) d = d.slice(dc.length);
  d = d.replace(/^0+/, '');
  return d ? '0' + d : '';
}
// walletLocalPhone() strips everything but digits and forces a leading
// national-trunk zero back on -- correct for a mobile money number, but it
// would mangle a genuine bank account number (which is not read as "a
// phone number missing its leading 0"). A bound bank account's `phone`
// field already holds exactly what the member entered and MarzPay
// validated, unaltered -- shown as-is.
function walletDestDisplay(w){
  if (!w) return '';
  return isMobileMoneyNetwork(w.network) ? walletLocalPhone(w.phone) : String(w.phone || '');
}
function walProviderOptionsHtml(){
  return walProviders().map(p => `<button type="button" class="prov-opt" onclick="pickProvider('${esc(p)}')">${esc(walShort(p))}</button>`).join('');
}
function walRowsHtml(){
  return (STATE.bankAccounts || []).slice(0, 1).map(a => `
    <div class="v-wal-row"><b>${esc(walShort(a.network))}</b><span>${esc(maskedTail(a.phone))}</span><em>${esc(String(a.holder || '').toUpperCase())}</em></div>`).join('');
}
// The one saved wallet is edited in place: its provider, number and holder
// fill the form (only into empty fields, so nothing the member typed is lost).
// The Account Number box is a phone box for mobile money and a plain text box for a bank (letters allowed).
function applyWalDestKind(nowBank, crypto){
  const dest = $('walPhone'); if (!dest) return;
  dest.type = nowBank ? 'text' : 'tel';
  dest.inputMode = nowBank ? 'text' : 'numeric';
  dest.autocomplete = nowBank ? 'off' : 'tel';
  dest.autocapitalize = 'off'; dest.spellcheck = false;
  dest.placeholder = crypto ? 'Wallet address' : nowBank ? 'Account number' : phoneHintBody();
}
function prefillWallet(){
  const w = currentWallet(); if (!w) return;
  const prov = $('walProvider'), ph = $('walPhone'), holder = $('walHolder');
  if (prov && !prov.value) { prov.value = walShort(w.network); prov.dataset.network = w.network; }
  applyWalDestKind(!isMobileMoneyNetwork(w.network), isCryptoNetwork(w.network));
  if (w.network === 'Manual Pay' && ph) ph.placeholder = 'Account number';
  if (ph && !ph.value) ph.value = walletDestDisplay(w);
  if (ph) walCardNum(ph.value);
  if (holder && !holder.value) holder.value = String(w.holder || '');
}
// Only the card, the heading and the "Your Wallet" rows: the typed fields are never touched.
function paintWalletParts(){
  const card = $('walCardBox'); if (card) { card.innerHTML = vWalletCardHtml(currentWallet()); const h = $('walHolder'); if (h && h.value) walCardName(h.value); }
  const head = $('walEditHead'); if (head) head.textContent = currentWallet() ? 'Edit Wallet' : 'Bind Wallet';
  const rows = $('walRows'); if (rows) rows.innerHTML = walRowsHtml();
  const own = $('walYours'); if (own) own.style.display = (STATE.bankAccounts || []).length ? '' : 'none';
  prefillWallet();
}
function renderWalletSheet(){
  const w = currentWallet();
  $('sheetBody').innerHTML = `<div class="ck-bind reveal-in">
    <div id="walCardBox">${vWalletCardHtml(w)}</div>
    <div id="walFormGroup">
      <label class="ck-lab" for="walHolder">Real Name</label>
      <div class="ck-in"><input id="walHolder" type="text" maxlength="60" autocomplete="name" enterkeyhint="next" placeholder="Enter real name" value="${w ? esc(String(w.holder || '')) : ''}" oninput="walCardName(this.value)"></div>
      <label class="ck-lab" for="walProvider">Wallet</label>
      <div class="prov-pick" id="walProviderPick">
        <div class="ck-in prov-input"><input id="walProvider" type="text" autocomplete="off" placeholder="Select wallet" oninput="filterProviders()" onfocus="openProviderList()"></div>
        <div class="prov-list" id="walProviderList">${walProviderOptionsHtml()}</div>
      </div>
      <label class="ck-lab" for="walPhone">Wallet Account</label>
      <div class="ck-in"><input id="walPhone" type="tel" inputmode="numeric" autocomplete="tel" enterkeyhint="done" placeholder="Enter Wallet Account" oninput="handleWalDestInput(this)"></div>
      <button class="ck-confirm" id="walSaveBtn" type="button" onclick="submitWallet()">Confirm</button>
    </div>
    <span id="walEditHead" hidden></span><div id="walYours" hidden><div id="walRows"></div></div>
  </div>`;
  prefillWallet();
}
window.walCardWallet = function(name){ const n = document.querySelector('#walCardBox .ck-bcard-w'); if (n) n.textContent = walShort(name || ''); };
window.walCardNum = function(v){ const n = document.querySelector('#walCardBox .ck-bcard-a'); if (n) { n.textContent = String(v || ''); walFitCardText(n); } };
// A long wallet address (34 or 42 characters) is shown smaller and wraps inside the card instead of running out of it.
function walFitCardText(n){
  const long = String(n.textContent || '').length > 22;
  n.style.fontSize = long ? '12.5px' : ''; n.style.lineHeight = long ? '18px' : ''; n.style.wordBreak = long ? 'break-all' : '';
}
window.walCardName = function(v){ const n = document.querySelector('#walCardBox .ck-bcard-n'); if (n) n.textContent = 'Real Name : ' + String(v || ''); };
window.openProviderList = function(){ const box = $('walProviderPick'); if (box) box.classList.add('open'); };
window.filterProviders = function(){
  const inp = $('walProvider'); if (!inp) return;
  if (inp.dataset.network) inp.dataset.lastNetwork = inp.dataset.network;   // remembered so pickProvider knows what was chosen before
  inp.dataset.network = '';
  const q = inp.value.trim().toLowerCase();
  document.querySelectorAll('#walProviderList .prov-opt').forEach(b => { b.style.display = !q || b.textContent.toLowerCase().includes(q) ? '' : 'none'; });
  openProviderList();
};
window.pickProvider = function(name){
  const inp = $('walProvider');
  const prev = inp ? (inp.dataset.network || inp.dataset.lastNetwork || walFull(inp.value)) : '';
  if (inp) { inp.value = walShort(name); inp.dataset.network = name; inp.dataset.lastNetwork = name; }
  walCardWallet(name);
  const box = $('walProviderPick');
  if (box) box.classList.remove('open');
  document.querySelectorAll('#walProviderList .prov-opt').forEach(b => { b.style.display = ''; });
  const nowBank = !isMobileMoneyNetwork(name);
  const dest = $('walPhone');
  if (dest) {
    applyWalDestKind(nowBank, isCryptoNetwork(name));
    if (name === 'Manual Pay') dest.placeholder = 'Account number';
    // Crossing the mobile-money/bank boundary clears what was typed: a phone number is never a bank account number. With no provider
    // chosen yet nothing says what the box held, so a number that looks like a phone number is cleared when a bank is picked.
    const wasBank = prev ? !isMobileMoneyNetwork(prev) : false;
    if (prev ? (wasBank !== nowBank || isCryptoNetwork(prev) !== isCryptoNetwork(name)) : (nowBank && /^0?7\d{8}$/.test(String(dest.value).replace(/\D/g, '')))) dest.value = '';
  }
};
window.handleWalDestInput = function(el){
  if (isMobileMoneyNetwork(walNetwork())) { sanitizePhoneInput(el); walCardNum(el.value); return; }
  // A bank account number is letters and digits only (what the server accepts); anything else typed is dropped as it is typed.
  { const bad = walNetwork() === 'Manual Pay' ? /[^A-Za-z0-9._@+\-]/g : /[^A-Za-z0-9]/g; if (bad.test(el.value)) el.value = el.value.replace(bad, ''); }
  walCardNum(el.value);
};
// Tapping anywhere else closes it, the way a real picker behaves. Bound once
// on the document rather than per-render so repainting the panel cannot leave
// duplicate listeners behind.
document.addEventListener('click', function(e){
  const box = document.getElementById('walProviderPick');
  if (box && box.classList.contains('open') && !box.contains(e.target)) box.classList.remove('open');
});
window.submitWallet = async function(){
  const network = walNetwork();
  const phone = $('walPhone').value;
  const holder = $('walHolder').value.trim();
  if (holder.split(/\s+/).filter(Boolean).length < 2) return notify('Your real name should be in the format: FirstName LastName');
  if (!network) return notify('Select your wallet provider.');
  if (!String(phone).trim()) return notify('Enter Wallet Account');
  // Mobile money keeps its own digit-count check; a bank account number is
  // never phone-shaped, so it only needs to be present and a plausible
  // length -- never capped tighter than that (see handleWalDestInput()'s
  // own comment for why), the server does the real validation against
  // MarzPay before this is ever saved.
  if (isCryptoNetwork(network)) {
    const addr = String(phone).replace(/\s+/g, '');
    if (network === 'USDT TRC20' ? !/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr) : !/^0x[0-9a-fA-F]{40}$/.test(addr))
      return notify(network === 'USDT TRC20' ? 'Enter a valid Tron wallet address (starts with T, 34 characters).' : 'Enter a valid BNB Smart Chain wallet address (0x followed by 40 letters and digits).');
  } else if (network === 'Manual Pay') {
    if (!/^[A-Za-z0-9._@+\-]{4,64}$/.test(String(phone).replace(/\s+/g, ''))) return notify('Enter a valid account number.');
  } else if (isMobileMoneyNetwork(network)) {
    if (String(phone).replace(/\D/g, '').length < 9) return notify('Enter a valid wallet account number.');
  } else if (String(phone).trim().length < 4) {
    return notify('Enter a valid bank account number.');
  }
  const btn = $('walSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving…';
  const r = await post('/bank/save', { holder, network, phone });
  btn.disabled = false; btn.textContent = 'Confirm';
  if (r.stale) return;
  if (r.status !== 'success') return notify(r.message || 'Could not save your wallet.');
  return finishWalletSave();
};
// Tail of a successful /bank/save.
async function finishWalletSave(){
  // One wallet only: /bank/save edits it in place, so just re-read and show it.
  const fresh = await api('/bank/list');
  STATE.bankAccounts = fresh.status === 'success' ? fresh.accounts : (STATE.bankAccounts || []);
  notify('Wallet saved');
  if (_openSheetTitle === 'Wallet') renderWalletSheet();
}
// ── NOTIFY DIALOG (Notify.dc.html) ──
// The app-wide validation alert: dimmed backdrop, amber warning triangle,
// message, one pill OK. Replaces notify() for anything the member must
// acknowledge before continuing (toast is still used for confirmations
// that need no acknowledgement, e.g. "Copied", "Wallet saved").
// `onClose` lets a caller do something once the member has acknowledged the
// dialog -- used by the insufficient-balance path to send them to Deposit.
// It is one-shot and cleared on close, so a later plain notify() can never
// inherit a stale callback.
var _notifyOnClose = null;
var _notifyTimer = null;
function dismissNotify(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.remove('show');
  _notifyOnClose = null;
}
window.notify = function(message, onClose){
  $('notifyMsg').textContent = String(message || '');
  { const card = $('notifyMsg').parentNode;
    if (card && card.classList) {
      card.classList.toggle('long', String(message || '').length > 60);
      const au = $('authScreen');
      card.classList.toggle('authtoast', !!(au && au.style.display !== 'none' && au.offsetParent !== null));
    } }
  // Good news gets the tick, everything else (errors and "please do this first")
  // the circled cross, as in the screens.
  const good = /success|✓|copied|saved|done|now running|redeemed|submitted|sent|changed|processing|updated|claimed|unlocked|bound/i.test(String(message || '')) && !/not |fail|could not|cannot|insufficient|invalid|incorrect|wrong|isn't|already|status changed|bind it|add a payout/i.test(String(message || ''));
  const ic = $('notifyIc');
  if (ic) { ic.innerHTML = good ? VI.okCircle : VI.errCircle; ic.className = 'notify-ic ' + (good ? 'ok' : 'err'); }
  _notifyOnClose = typeof onClose === 'function' ? onClose : null;
  $('notifyBg').classList.add('show');
  // Auto-dismisses on its own (a toast, not a dialog the member must
  // acknowledge) -- tapping it early still works via closeNotify() on the
  // card's own onclick, which clears this same timer first.
  if (_notifyTimer) clearTimeout(_notifyTimer);
  // A longer message (two lines) stays a little longer so it can be read.
  _notifyTimer = setTimeout(closeNotify, String(message || '').length > 80 ? 4800 : String(message || '').length > 45 ? 2600 : 1400);   // a long message (the withdrawal summary) needs time to be read
};
window.closeNotify = function(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.remove('show');
  const fn = _notifyOnClose;
  _notifyOnClose = null;
  if (fn) fn();
};

// The Help dialog (Home "Help Me", My "Help Me"): the two contact links the
// admin already sets -- Channel = the Telegram group, Service = Telegram
// customer service -- in a centred dialog.
window.openHelpDialog = function(title){
  const s = STATE.settings || {};
  const btn = (url, label) => url
    ? `<a class="v-help-b" href="${esc(url)}" target="_blank" rel="noopener">${VI.plane}<span>${label}</span></a>`
    : `<button class="v-help-b" type="button" onclick="notify('No ${label.toLowerCase()} link is set yet.')">${VI.plane}<span>${label}</span></button>`;
  $('helpCard').innerHTML = `
    <span class="v-help-ic">${VI.headset}</span>
    <h3>${esc(title || 'Help')}</h3>
    <div class="v-help-btns">${btn(s.telegramGroup || s.telegramChannel, 'Channel')}${btn(s.supportTelegram, 'Service')}</div>
    <button class="v-help-close" type="button" onclick="closeHelpDialog()">Close</button>`;
  $('helpBg').classList.add('show');
  lockBodyScroll(); dlgOpened();
};
window.closeHelpDialog = function(){
  $('helpBg').classList.remove('show'); dlgClosed();
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};

// ── TRANSACTION STATEMENT ──
// One professional statement surface. Categories stay horizontal at the top;
// no balance hero, avatar discs, record cards or separate deposit/withdraw/
// earnings screens.
var STATEMENT_TURNTABLE_TYPES = new Set(['turntable','spin','spin_bonus']);
var STATEMENT_FRUIT_TYPES = new Set(['fruit','fruit_win','fruit_bet']);
var STATEMENT_NOT_INCOME = new Set(['deposit','admin_credit','withdraw','invest','investment','investment_refund','investment_return','tapduel_stake','tapduel_refund']);
function statementCategoryMatch(cat, t){
  if (cat === 'income' || cat === 'all') return !STATEMENT_NOT_INCOME.has(t.type);
  if (cat === 'deposit') return t.type === 'deposit' || t.type === 'admin_credit';
  if (cat === 'withdraw') return t.type === 'withdraw';
  if (cat === 'turntable') return STATEMENT_TURNTABLE_TYPES.has(t.type);
  if (cat === 'fruit') return STATEMENT_FRUIT_TYPES.has(t.type);
  return true;
}
function statementDescription(t){
  if (t.type === 'deposit') return 'Deposit';
  if (t.type === 'withdraw') return 'Withdraw';
  if (t.type === 'cashback') return /hourly/i.test(String(t.description || '')) ? 'Hourly Earnings' : 'Daily Earnings';
  if (t.type === 'investment_return') return 'Purchase Returned';
  if (t.type === 'commission') return 'Referral Commission';
  if (t.type === 'promocode') return 'Gift Code';
  if (t.type === 'checkin') return 'Check-in Reward';
  if (t.type === 'welcome_bonus') return 'Welcome Bonus';
  if (t.type === 'team_reward') return 'Team Reward';
  if (t.type === 'mission_salary') return 'Mission Salary';
  if (t.type === 'mission_deposit_reward') return 'Mission Reward';
  if (STATEMENT_TURNTABLE_TYPES.has(t.type)) return 'Lucky Wheel';
  if (t.type === 'admin_credit') return 'Deposit';
  if (t.type === 'invest' || t.type === 'investment') return 'Purchase';
  if (t.type === 'investment_refund') return 'Refund';
  if (t.type === 'tapduel_stake') return 'Tap Duel stake';
  if (t.type === 'tapduel_win') return 'Tap Duel win';
  if (t.type === 'tapduel_refund') return 'Tap Duel stake returned';
  return 'Transaction';
}
// The pill under a row: orange while it is still moving, green once paid,
// red when it failed. A finished credit shows a plain blue description line
// instead (the screens do the same for "Daily Earnings").
function statementChip(t){
  // The words in a free-text description only describe a deposit or a withdrawal; on a credit or a gift they are the admin's note.
  const describes = t.type === 'deposit' || t.type === 'withdraw';
  const raw = String(t.status || '').toLowerCase() + (describes ? ' ' + String(t.description || '').toLowerCase() : '');
  if (/fail|declin|reject|cancel|error/.test(raw)) return { text: 'Failed', cls: 'bad' };
  if (/pend|process|await|initiating|creating|sending/.test(raw)) return { text: t.type === 'deposit' ? 'Pending Deposit' : t.type === 'withdraw' ? 'Processing Payment' : 'Pending', cls: 'wait' };
  if (t.type === 'withdraw') return { text: 'Paid', cls: 'ok' };
  return null;
}
function statementDate(t){
  // "25/09/2026 10:57": day first and no seconds, as on the owner's Balance Record. The moment comes from the row's own
  // timestamp (read on the member's clock like the Income dates); a row without one falls back to the stored text,
  // which the server writes month-first, turned round here.
  const pad = n => String(n).padStart(2, '0');
  const ms = t.createdAt ? new Date(t.createdAt).getTime() : NaN;
  if (Number.isFinite(ms)) { const d = new Date(ms); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; }
  const m = String(t.date || '').match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  const day = m ? `${m[2]}/${m[1]}/${m[3]}` : String(t.date || '');
  return (day + (t.time ? ' ' + String(t.time).slice(0, 5) : '')).trim();
}
// ── BALANCE DETAILS: Income details / Deposit Records / Withdrawal Records ──
// One page with three tabs. Every time it opens (or a tab is tapped) it starts empty ("NO DATA"), the dark loading box asks the
// server for this member's own records, and only then are the rows shown. "No more data" appears when the end of the list is reached.
var _balTab = 'income', _balSub = 'mine', _balSeq = 0, _balToastAt = 0;
var BAL_TITLES = { income: 'Balance Details', deposit: 'Deposit Records', withdraw: 'Withdrawal Records' };
function balNum(n){ return (Math.round((Number(n) || 0) * 100) / 100).toFixed(2); }
function balIsFail(t){ const c = statementChip(t); return !!(c && c.cls === 'bad'); }
function balIsWait(t){ const c = statementChip(t); return !!(c && c.cls === 'wait'); }
function balTitle(t){
  if (t.type === 'deposit' || t.type === 'admin_credit') return 'Recharge';
  if (t.type === 'withdraw') return balIsFail(t) ? 'Withdrawal Failed' : balIsWait(t) ? 'Withdrawal Processing' : 'Withdrawal Successful';
  if (t.type === 'cashback') return 'Device Profit';
  if (t.type === 'commission') { const n = Number(t.commissionLevel); return 'Level ' + ((Number.isFinite(n) ? n : 0) + 1) + ' Buy Rewards'; }
  // A product the admin activated for the member: "Free ( Gold )", with nothing taken from the balance.
  if (t.type === 'investment' && /activated$/i.test(String(t.description || ''))) return 'Free ( ' + String(t.description).replace(/\s*activated$/i, '').trim() + ' )';
  return statementDescription(t);
}
// Newest first, each row with the wallet balance right after it (worked back from the balance the member has now).
function balLedger(){
  let run = Number((STATE.account || {}).walletBalance) || 0;
  const out = [];
  for (const t of (STATE.transactions || [])) {
    out.push({ t, after: run });
    // A deposit still waiting for payment has NOT reached the wallet, so it must not be taken off the running balance of the rows below it.
    if (!(t.type === 'deposit' && t.status === 'pending')) run = Math.round((run - (Number(t.amount) || 0)) * 100) / 100;
  }
  return out;
}
function balRecStatus(t){
  if (balIsFail(t)) return { text: 'Failure', cls: 'bad' };
  if (balIsWait(t)) return { text: t.type === 'deposit' ? 'Pending Payment' : 'Processing', cls: 'wait' };
  return { text: 'Success', cls: 'ok' };
}
function balRowsHtml(){
  const led = balLedger();
  if (_balTab === 'income') {
    const rows = led.filter(x => _balSub === 'sub' ? x.t.type === 'commission' : x.t.type !== 'commission');
    return rows.map(({ t, after }) => {
      let amt = recordsRowAmount(t);
      if (t.type === 'withdraw' && balIsFail(t)) amt = Math.abs(amt);
      return `<article class="ck-br"><b class="ck-br-t">${esc(balTitle(t))}</b><span class="ck-br-d">${esc(ckStamp(t.createdAt) || statementDate(t))}</span><span class="ck-br-a">${(amt < 0 || (amt === 0 && t.type === 'investment')) ? '-' : '+'} ${esc(balNum(Math.abs(amt)))}</span><span class="ck-br-b">Balance : ${esc(balNum(after))}</span></article>`;
    }).join('');
  }
  const thumb = STATE.recThumb ? ` style="background-image:url('${esc(STATE.recThumb)}')"` : '';
  return led.filter(x => _balTab === 'deposit' ? (x.t.type === 'deposit' || x.t.type === 'admin_credit') : x.t.type === 'withdraw').map(({ t }) => {
    const st = balRecStatus(t);
    return `<article class="ck-rc"><span class="ck-rc-img${STATE.recThumb ? ' has-img' : ''}"${thumb}></span><div class="ck-rc-in"><b class="ck-rc-t">${_balTab === 'deposit' ? 'Deposit' : 'Withdraw'}</b><b class="ck-rc-a">${esc(ckMoney(Math.abs(recordsRowAmount(t))))}</b><span class="ck-rc-d">${esc(ckStamp(t.createdAt) || statementDate(t))}</span><b class="ck-rc-s ${st.cls}">${st.text}</b></div></article>`;
  }).join('');
}
function balPaint(animate){
  const list = $('balList'); if (!list) return;
  const html = balRowsHtml();
  list.innerHTML = html || '<div class="v-empty ck-nodata-bd">NO DATA</div>';
  // The records rise into place one after another when they arrive (not on the quiet refreshes).
  if (animate) Array.from(list.children).forEach((k, i) => { k.style.animationDelay = Math.min(i, 9) * 70 + 'ms'; void k.offsetWidth; k.classList.add('ck-rise'); });
}
function balNoMore(){
  const sb = $('sheetBg'); if (!sb || _openSheetTitle !== 'Balance Record' || Date.now() - _balToastAt < 2600) return;
  const atEnd = sb.scrollHeight - sb.scrollTop - sb.clientHeight < 40;
  if (!atEnd) return;
  _balToastAt = Date.now(); ckSuccessToast('No more data');
}
async function balLoad(){
  const seq = ++_balSeq;
  const list = $('balList'); if (list) list.innerHTML = '<div class="v-empty ck-nodata-bd">NO DATA</div>';
  ckExpectLoad();
  const r = await api('/transactions');
  if (seq !== _balSeq || _openSheetTitle !== 'Balance Record') return;
  if (r.status === 'success') { STATE.transactions = r.transactions; STATE.transactionsTruncated = !!r.truncated; }
  else if (!Array.isArray(STATE.transactions)) STATE.transactions = [];
  balPaint(true);
  setTimeout(balNoMore, 450);
}
function balShell(){
  const tabs = ['income', 'deposit', 'withdraw'].map(k => `<button type="button" data-cat="${k}" class="${_balTab === k ? 'on' : ''}" onclick="balSwitch('${k}')">${k === 'income' ? 'Income details' : k === 'deposit' ? 'Deposit' : 'Withdraw'}</button>`).join('');
  const body = _balTab === 'income'
    ? `<div class="ck-bd-card"><div class="ck-seg" id="incSeg"><button type="button" data-t="mine" class="${_balSub === 'mine' ? 'on' : ''}" onclick="balSub('mine')">My Income</button><button type="button" data-t="sub" class="${_balSub === 'sub' ? 'on' : ''}" onclick="balSub('sub')">Subordinate Income</button></div><div id="balList"></div></div>`
    : `<div class="ck-bd-recs"><div id="balList"></div></div>`;
  return `<div class="ck-bd"><div class="ck-bd-tabs" id="statementTabs">${tabs}</div>${body}</div>`;
}
window.balSwitch = function(tab){
  if (!['income', 'deposit', 'withdraw'].includes(tab) || tab === _balTab) return;
  _balTab = tab;
  const ttl = $('sheetTitle'); if (ttl) ttl.textContent = BAL_TITLES[tab];
  $('sheetBody').innerHTML = balShell();
  balLoad();
};
window.balSub = function(sub){
  _balSub = sub === 'sub' ? 'sub' : 'mine';
  document.querySelectorAll('#incSeg button').forEach(b => b.classList.toggle('on', b.dataset.t === _balSub));
  balLoad();
};
window.openBalanceDetails = function(tab){
  _balTab = ['income', 'deposit', 'withdraw'].includes(tab) ? tab : 'income'; _balSub = 'mine';
  openSheet('Balance Record', balShell());
  $('sheetBg').classList.add('ck-bd-page');
  { const ttl = $('sheetTitle'); if (ttl) ttl.textContent = BAL_TITLES[_balTab]; }
  const sb = $('sheetBg'); if (sb && !sb._balScroll) { sb._balScroll = true; sb.addEventListener('scroll', balNoMore, { passive: true }); }
  balLoad();
};
// The older entry points still work.
window.openIncomeDetails = function(){ return openBalanceDetails('income'); };
window.openTransactionStatement = function(cat){ return openBalanceDetails(cat === 'deposit' ? 'deposit' : cat === 'withdraw' ? 'withdraw' : 'income'); };
window.openBalanceRecordSheet = function(tab){ return openBalanceDetails(tab); };
function renderStatement(){ balPaint(); }

// ── MESSAGES (MessagesList.dc.html / Messages.dc.html) ──
// Real inbox, backed by /messages (admin-authored broadcasts) with per-
// member read state. Snow has no equivalent -- see CLAUDE.md.
window.openMessagesSheet = async function(){
  // Opens as the header alone with the loading box, then the list (or NO DATA) appears once.
  ckExpectLoad();
  openSheet('Messages', '<div id="msgBody"></div>');
  const r = await api('/messages');
  if (r.status === 'success') STATE.messages = r.messages;
  else if (!Array.isArray(STATE.messages)) STATE.messages = [];
  if (_openSheetTitle === 'Messages') renderMessagesList();
  updateMessageBadge();
};
function messagePreview(body){
  const flat = String(body || '').replace(/\s+/g, ' ').trim();
  return flat.length > 48 ? flat.slice(0, 48) + '…' : flat;
}
function renderMessagesList(){
  const box = $('msgBody');
  if (!box) return;
  const list = STATE.messages || [];
  if (!list.length) { box.innerHTML = '<div class="v-empty ck-nodata">NO DATA</div>'; return; }
  box.innerHTML = '<div class="reveal-in">' + list.map((m, i) => `
    <button class="msg-row${m.read ? ' read' : ''}" onclick="openMessageDetail(${i})">
      <span class="av">${VI.bottle}</span>
      <span class="txt">
        <span class="top">
          <span class="t1">${esc(m.title || '')}</span>
          <span class="date">${esc(m.date || '')}<br>${esc(m.time || '')}</span>
        </span>
        <span class="t2">${esc(messagePreview(m.body))}</span>
      </span>
    </button>`).join('') + '</div>';
}
window.openMessageDetail = async function(index){
  const m = (STATE.messages || [])[index];
  if (!m) return;
  $('msgDetail').innerHTML = `
    <button class="xbtn" onclick="closeMessageDetail()" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6L6 18"></path></svg></button>
    <div class="head">
      <div class="av">${VI.bottle}</div>
      <div>
        <h2>${esc(m.title || '')}</h2>
        <div class="date">${esc(m.date || '')} ${esc(m.time || '')}</div>
      </div>
    </div>
    <div class="ln"></div>
    <div class="content">${esc(m.body || '')}</div>`;
  // Its own history entry, mirroring openSheet(). Without one, the phone Back
  // button consumed the Messages SHEET's entry instead and tore the list down
  // while leaving this popup floating over nothing -- the same "it won't go
  // away" the nav tap showed, by a different route. replaceState when it is
  // somehow already open, for openSheet()'s reason: stacking two entries for
  // one visible popup breaks the NEXT Back press as well.
  const detailWasOpen = $('msgDetailBg').classList.contains('show');
  $('msgDetailBg').classList.add('show');
  if (detailWasOpen) history.replaceState({ msgDetail: true }, '', '');
  else history.pushState({ msgDetail: true }, '', '');
  if (m.read) return;
  m.read = true;
  renderMessagesList();
  updateMessageBadge();
  await post('/messages/read', { messageId: m.id });
};
// The X goes through history too, so the popup has exactly ONE way to close
// and Back and the X cannot drift apart. popstate below does the actual
// hiding; the direct removal is only for a state that is not ours (nothing
// reaches it today, but a missing entry must still close the popup rather
// than trap the member behind it).
window.closeMessageDetail = function(){
  if (history.state && history.state.msgDetail) { history.back(); return; }
  $('msgDetailBg').classList.remove('show');
};
// Deliberate no-op (owner: "remove notification bell ... svgs in top right
// everywhere"). This used to paint an unread dot onto the top bar's bell
// button; that button no longer exists on ANY screen -- Messages is now
// reached from Account's own row list instead (acctRowHtml(ICONS.bell,
// ..., 'Messages', ..., 'openMessagesSheet()')), which has nowhere
// sensible to keep a live badge dot from every screen the way the top bar
// did. Kept as a callable no-op rather than deleted, since every call
// site (5+ spots across deposit/withdraw completion, page renders) would
// otherwise need its own guard -- same precedent as maybeShowAnnouncement()
// elsewhere in this file after its own feature was removed.
function updateMessageBadge(){}

function vPwBox(id, placeholder, pin){
  return `<div class="v-pbox"><input id="${id}" type="text" placeholder="${esc(placeholder)}"${pin ? ' inputmode="numeric" maxlength="6" autocomplete="one-time-code"' : ' autocomplete="off"'}></div>`;
}
window.openChangeLoginPasswordSheet = function(){
  openSheet('Change Password', `<div class="ck-pw">
    <div class="ck-pi-art" aria-hidden="true">${CK_PW_ART}</div>
    <div class="ck-pw-card">
      <label class="ck-lab" for="lpOld">Old Password</label><div class="ck-in"><input id="lpOld" type="password" placeholder="Please enter your old password" autocomplete="off"></div>
      <label class="ck-lab" for="lpNew">New Password</label><div class="ck-in"><input id="lpNew" type="password" placeholder="Please new password" autocomplete="off"></div>
      <label class="ck-lab" for="lpNew2">New Password 2</label><div class="ck-in"><input id="lpNew2" type="password" placeholder="Please new password again" autocomplete="off"></div>
      <button class="ck-confirm" id="lpSaveBtn" type="button" onclick="submitLoginPasswordChange()">Confirm</button>
    </div>
  </div>`);
  $('sheetBg').classList.add('ck-pw-page');
};
window.submitLoginPasswordChange = async function(){
  const oldPass = $('lpOld').value;
  const newPass = $('lpNew').value;
  const confirm = $('lpNew2').value;
  if (!oldPass) return notify('Old password must be entered');
  if (!newPass || newPass.length < 6) return notify('Your new password must be at least 6 characters.');
  if (newPass !== confirm) return notify('The two new passwords do not match.');
  if (newPass === oldPass) return notify('Your new password must be different from the old one.');
  const btn = $('lpSaveBtn');
  btn.disabled = true; btn.textContent = 'Saving…';
  try {
    await window.fbChangePassword(phoneToEmail((STATE.account || {}).phone), oldPass, newPass);
    { const kept = savedLoginGet(); if (kept && localDigits(kept.phone) === localDigits((STATE.account || {}).phone)) savedLoginSet(kept.phone, newPass); }
    btn.disabled = false; btn.textContent = 'Confirm';
    closeSheet({ fromAction: true });
    notify('Login password changed');
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Confirm';
    // fbErrMsg's wrong-credential copy names the phone number, which only
    // makes sense on the login screen -- here the only thing that can be
    // wrong is the old password itself.
    const code = e && e.code || '';
    notify(code === 'auth/invalid-credential' || code === 'auth/wrong-password'
      ? 'That is not your current login password.'
      : fbErrMsg(e));
  }
};

// ── CHANGE TRADE PASSWORD (ChangePassword.dc.html) ──
// The 6-digit PIN that confirms withdrawals. PersonalCare uses 6 digits where Snow
// used 5 -- server.js validates the same length on /account/transaction-pin/change.
// Shared by every full-screen overlay (sheets, the announcement dialog, the
// gift-code modal, confirm dialogs) that needs to stop the page behind it
// from moving while it's open. Locking body.style.overflow alone isn't
// enough -- <html> (document.documentElement), not <body>, is the actual
// CSSOM "scrolling element" in standards mode, so a forceful drag/overscroll
// could still shift the whole layout viewport with only body locked,
// letting the fixed bottom-nav bar peek in at the edge during the bounce
// (owner: "when l scroll or force scroll the withdrawal screen it shows
// some bits of bottom navigation"). Locking both closes that gap.
function lockBodyScroll(){
  document.documentElement.style.overflow = 'hidden';
  document.body.style.overflow = 'hidden';
}
function unlockBodyScroll(){
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
}

// ── SHEETS ──
// Tracks which sheet's content is currently showing in the one shared
// #sheetBody -- every deferred (post-await) repaint in a sheet's own open*
// function should check this, not merely "does #sheetBody exist" (it
// always does, it's a static element whose innerHTML just gets replaced).
// See openWithdrawSheet/openWalletSheet.
var _openSheetTitle = null;
// Used by showPage()'s deferred maybeShowAnnouncement() call to check whether
// the member has since opened a sheet or a confirm dialog on top of Home
// while the announcement's own wait was still in flight -- none of those
// are page navigations (STATE.page stays 'home' throughout), so
// _openSheetTitle alone isn't enough on its own.
// 30000 -> 30,000 (thousands separators for whole amounts printed inside a sentence); anything that is not a plain number is left as it is.
function vGroup(n){ const x = Number(n); return Number.isFinite(x) ? numGroup(x, false) : String(n); }
function isAnyOverlayOpen(){
  return !!(_openSheetTitle
    || ($('payScreen') && $('payScreen').classList.contains('show'))
    || ($('msgDetailBg') && $('msgDetailBg').classList.contains('show'))
    || ($('notifyBg') && $('notifyBg').classList.contains('show'))
    || ($('confirmBg') && $('confirmBg').classList.contains('show'))
    // The recharge result modal (Round 82) came after this guard was first
    // written and was never added to it -- it is exactly the kind of thing
    // the announcement must never land on top of, since it carries the
    // outcome of a payment the member is waiting on.
    || ($('depStatusBg') && $('depStatusBg').classList.contains('show'))
    // The announcement dialog itself, now that it's real again -- so a
    // second trigger (e.g. Withdraw closing right after Deposit already
    // opened it) can't stack a second announcement on top of the first.
    || ($('depStatusBg') && $('depStatusBg').classList.contains('show'))
    || ($('annBg') && $('annBg').classList.contains('show')));
}
// Owner: "when you logout and login again, the system freezes and no
// scrolling... only if you go back to homescreen and scroll so other pages
// scroll too" -- root-caused, not guessed at: maybeAnnounceOnEntry() fires
// the announcement dialog on every login (see its own comment below), which
// calls lockBodyScroll(); right around the same moment, bootFromNetwork()
// also fires a "Login successful" notify() toast. If the member closes the
// announcement WHILE that toast is still in its ~1.4s auto-dismiss window,
// closeAnnouncement() (and closeConfirm(), the same shape of bug) checked
// isAnyOverlayOpen() -- which counts a visible toast as "something is still
// in front" -- and skipped unlockBodyScroll() entirely. Nothing ever
// retries the unlock afterward, so document.documentElement/body stay
// permanently stuck at overflow:hidden (the app's real scroll mechanism --
// #pageHost/#app have no scroller of their own) for the rest of that
// session, on every page, until something else happens to call
// unlockBodyScroll() unconditionally (e.g. actually opening and closing a
// sheet, which is why visiting a page that involves one can look like it
// "fixes" things). Confirmed live: reproduced the exact toast-still-
// showing race against a real lockBodyScroll()/closeAnnouncement() pair and
// watched the unlock get silently skipped.
//
// The actual bug is isAnyOverlayOpen() answering two different questions
// with one check: "is there something else visible I shouldn't stack a new
// dialog on top of" (notifyBg/msgDetailBg are legitimately relevant there)
// vs. "is a REAL scroll lock still legitimately held" (notifyBg/msgDetailBg
// never call lockBodyScroll() at all, so a toast merely being visible must
// never be a reason to withhold unlockBodyScroll()). This narrower check
// answers only the second question.
function isScrollLockOverlayOpen(){
  return !!(_openSheetTitle
    || ($('confirmBg') && $('confirmBg').classList.contains('show'))
    || ($('depStatusBg') && $('depStatusBg').classList.contains('show'))
    || ($('annBg') && $('annBg').classList.contains('show')));
}

// Owner, superseding the earlier "fires when closing Deposit/Withdraw/Wallet
// back to Home" rule: "the dialog should appear when one also clicks back to
// home ie from assets to home, from network to home, and account to home, so
// remove those existing of from withdrawal, from deposit to home." The
// trigger is now a bottom-nav PAGE transition, not a sheet closing -- fires
// only when the tab just left is Assets, Network or Account and the tab just
// entered is Home. Deposit/Withdraw/Wallet are sheets, not STATE.page values
// (STATE.page stays 'home' the whole time one is open), so they were never
// part of this rule to begin with once the old sheet-based mechanism was
// removed -- nothing extra needed excluding them.
function maybeAnnounceAfterHomeNav(prevPage){
  if (['assets', 'network', 'account'].indexOf(prevPage) === -1) return;
  if (isAnyOverlayOpen()) return;         // something else is already in front
  maybeShowAnnouncement();
}
// Owner: "l also wanted the dialog to show when on every visit ie logging in
// again, registration like that." A second, independent trigger alongside
// the bottom-nav one above -- fires once, right after the loading screen
// comes down on login OR a fresh registration, from both places that ever
// happens (enterApp()'s cache-hit instant-boot path and bootFromNetwork()'s
// full-boot path). Not folded into maybeAnnounceAfterHomeNav() itself: that
// one deliberately requires a REAL prevPage of assets/network/account, which
// is never true on a fresh app entry (STATE.page is unset at that point), so
// this needed its own call rather than trying to make the nav-check pass.
function maybeAnnounceOnEntry(){
  if (isAnyOverlayOpen()) return;
  maybeShowAnnouncement();
}
function openSheet(title, bodyHtml){
  dismissNotify();
  ckExpectLoad();
  window._sheetSeq = (window._sheetSeq || 0) + 1;
  $('sheetBg').classList.remove('v-rec-page', 'ck-pi-page', 'ck-rules-page', 'ck-bind-page', 'ck-dep-page', 'ck-wd-page', 'ck-rec-page', 'ck-pw-page', 'ck-inc-page', 'ck-bd-page', 'ck-bonus-page', 'ck-wheel-page');
  $('sheetTitle').textContent = title;
  $('sheetBody').innerHTML = bodyHtml;
  // Withdraw's empty-state "Add withdrawal account" link opens Withdrawal
  // Accounts FROM WITHIN the already-open Withdraw sheet -- both render into
  // this same shared overlay, so without this check a second history entry
  // stacks on top of the first for what looks like one continuously-open
  // sheet. A single Back tap (or the X button) then only unwound the newest
  // entry, closing the whole overlay in one tap instead of returning to
  // Withdraw, and left a stale extra entry behind that broke the NEXT Back
  // press too. Replacing the entry in place when a sheet is already open
  // keeps stack depth at 1 regardless of how many sheets got chained, so
  // one Back/X tap always does exactly one consistent thing: close.
  const alreadyOpen = $('sheetBg').classList.contains('show');
  $('sheetBg').classList.add('show');
  document.body.classList.add('sheet-open');
  _openSheetTitle = title;
  if (alreadyOpen) history.replaceState({ sheet: title }, '', '');
  else history.pushState({ sheet: title }, '', '');
  lockBodyScroll();
}
// opts.fromAction/opts.navigating used to gate whether closing a sheet could
// trigger the announcement dialog (a submitted withdrawal, a recharge
// handing over to its result modal, or a tab tap all had to suppress it).
// The announcement no longer fires from a sheet closing at all -- see
// maybeAnnounceAfterHomeNav() -- so both flags are now inert; left on their
// call sites rather than stripped out of several submit-button paths for a
// purely cosmetic cleanup. opts.keepHistory is the one flag this function
// still reads.
// Backing out of Deposit or Withdraw onto Home reloads Home (the loading box, which really reads the account, investments and products),
// then the announcement dialog opens after the loading box, as it does on a tab change or a login.
function homeAfterSheet(title){
  if (title !== 'Deposit' && title !== 'Withdraw' && title !== 'Bonus' && title !== 'Lucky Wheel') return;
  if (STATE.page !== 'home' || isAnyOverlayOpen()) return;
  ckExpectLoad();
  renderHome();
  maybeShowAnnouncement();
}
window.closeSheet = function(opts){
  const wasOpen = _openSheetTitle;
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open');
  unlockBodyScroll();
  _openSheetTitle = null;
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
  // opts.keepHistory: the caller is retiring several overlay entries itself
  // with one history.go(-n) -- see showPage(). Only that caller sets it.
  if (!(opts && opts.keepHistory) && history.state && history.state.sheet) history.back();
  // Only the member's own Back (arrow): leaving for another tab, or a finished payment/withdrawal, is not a return to Home.
  if (!(opts && (opts.navigating || opts.fromAction))) homeAfterSheet(wasOpen);
};
// ── The Back button and pop-up dialogs ──
// Sheets and the message popup own a history entry, so Back closes them. The other dialogs (Buy confirm, Help, the
// announcement, the win card, the Download card) used not to, and Back with one of them open walked the member out
// of the app. Now each pushes ONE entry when it opens; Back closes the dialog and stays. When a dialog is closed
// with its own button its entry is removed a moment later (not at once: a page opened right after the close pushes
// its own entry, and a back() queued before that push would remove the wrong one); an entry that outlives its
// dialog is skipped over by the popstate handler below, so Back never "does nothing".
var _dlgIgnorePop = false, _dlgFromPop = false, _dlgCleanTimer = null;
function anyDialogOpen(){
  return !!(($('payScreen') && $('payScreen').classList.contains('show'))
    || ($('helpBg') && $('helpBg').classList.contains('show'))
    || ($('confirmBg') && $('confirmBg').classList.contains('show'))
    || ($('annBg') && $('annBg').classList.contains('show'))
    // The payment status page owns a history entry too: without it here, one Back left the page showing and the next left the app mid-payment.
    || ($('depStatusBg') && $('depStatusBg').classList.contains('show')));
}
function _dlgIgnore(){ _dlgIgnorePop = true; setTimeout(() => { _dlgIgnorePop = false; }, 700); }
function resetOverlayState(){
  try { gpLeave(true); } catch (_) {}
  document.body.classList.remove('deposit-status-open', 'sheet-open');
  // A session that ends (or a logout) takes every popup with it: the Buy confirm, Help, announcement, download and the win card used to stay
  // on top of the Login screen (the win card even showed the previous member's New Balance).
  ['confirmBg', 'helpBg', 'annBg', 'payScreen'].forEach(id => { const el = $(id); if (el) el.classList.remove('show'); });
  // The payment page goes with them: its countdown stops, its polls stop, and the password boxes it switched off come back (otherwise the Login
  // screen's password box stayed disabled after a session ended while the payment page was open).
  try { if (typeof _pg !== 'undefined') { _pg.token++; } pgStopTimer(); pgLockPasswordBoxes(false); document.title = brandName(); if (/^\/payment\//.test(location.pathname)) history.replaceState(history.state, '', '/'); } catch (_) {}
  _openSheetTitle = null; _depActiveDepositId = null; _withdrawSubmitting = false;
  if (_depSuccessRedirectTimer) { clearInterval(_depSuccessRedirectTimer); _depSuccessRedirectTimer = null; }
}
function dlgOpened(){
  if (_dlgCleanTimer) { clearTimeout(_dlgCleanTimer); _dlgCleanTimer = null; }
  if (history.state && history.state.dlg) history.replaceState({ dlg: 1 }, '', '');
  else history.pushState({ dlg: 1 }, '', '');
}
function dlgClosed(){
  if (_dlgFromPop) return;   // Back already took its entry away
  if (_dlgCleanTimer) clearTimeout(_dlgCleanTimer);
  _dlgCleanTimer = setTimeout(() => {
    _dlgCleanTimer = null;
    if (!anyDialogOpen() && history.state && history.state.dlg) { _dlgIgnore(); history.back(); }
  }, 400);
}
function closeTopDialog(){
  _dlgFromPop = true;
  try {
    if ($('payScreen') && $('payScreen').classList.contains('show')) { if (_pg.view === 'initiated' || _pg.view === 'unknown' || _pg.view === 'failed' || _pg.view === 'done') closePaymentPage(); else dlgOpened(); }
    else if ($('helpBg') && $('helpBg').classList.contains('show')) closeHelpDialog();
    else if ($('confirmBg') && $('confirmBg').classList.contains('show')) closeConfirm();
    else if ($('annBg') && $('annBg').classList.contains('show')) closeAnnouncement();
    else if ($('depStatusBg') && $('depStatusBg').classList.contains('show')) {
      // The payment status page: Back closes it once it has an answer (its Close button is showing). While the payment is still being
      // checked Back stays on the page (a real operation is in flight, as the page's own comment says), instead of walking out of the app.
      const cb = $('depStatusCloseBtn');
      if (cb && cb.style.display === 'block') closeDepositStatusModal(); else dlgOpened();
    }
  } finally { _dlgFromPop = false; }
}
// A tap on the edge of a text box (its padding or the currency sign beside the figure) focuses the box's input too.
document.addEventListener('click', (e) => {
  const box = e.target.closest && e.target.closest('.v-pbox,.v-pin,.v-amtrow,.v-uline');
  if (!box || e.target.closest('button,a,input,select,textarea')) return;
  const inp = box.querySelector('input'); if (inp) inp.focus();
});
window.addEventListener('popstate', (ev) => {
  if (tdPop()) return;                                           // Tap Duel: Back leaves it (or backs out of a search); a round in progress stays
  if (gpPop()) return;                                           // the payment pages (Manual Pay): Back closes them and stays on Deposit
  if (_dlgIgnorePop) { _dlgIgnorePop = false; return; }       // the removal of a leftover dialog entry: nothing to close
  if (anyDialogOpen()) { closeTopDialog(); return; }            // Back closes the dialog and stays where it is
  // The message detail sits ON TOP of the Messages sheet and carries its own
  // history entry, so unwinding it closes just the popup and lands back on
  // the sheet's entry -- the list is still open behind it, which is what
  // Back should do from a popup opened out of a list. Returning here is what
  // keeps the teardown below from taking the list with it.
  if ($('msgDetailBg') && $('msgDetailBg').classList.contains('show')) {
    $('msgDetailBg').classList.remove('show');
    return;
  }
  // The phone's own Back button, which never goes through closeSheet()
  // directly.
  const wasOpen = _openSheetTitle;
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open');
  unlockBodyScroll();
  _openSheetTitle = null;
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
  // Landed on an entry whose dialog is already closed: step over it so one Back is one visible step.
  if (ev && ev.state && ev.state.dlg) { _dlgIgnore(); history.back(); }
  homeAfterSheet(wasOpen);
});

// About page: an admin-authored ordered list of text/image blocks (see
// /public/about-content), rendered as an article and revealed block-by-
// block as the member scrolls (owner: "whenever one scrolls down, images
// and words I placed show animation").
let _aboutScrollObserver = null;


// Owner: "make daily checkin to reset at 00:00 not 24hrs" -- reverts back to
// a calendar-midnight (EAT, UTC+3) daily reset instead of Round 87's rolling
// 24h cooldown. STATE.account.lastCheckinAt is still the real epoch-ms
// timestamp server.js already returns -- only the "when does the cooldown
// lift" math changes, from "+24h" to "the next EAT midnight after
// lastCheckinAt's own calendar day." The live "Available in HH:MM:SS"
// countdown (same startCheckinCountdown() ticking pattern
// startPlanCountdowns() already uses on My Products) is kept -- it now
// counts down to that real midnight instant instead of a moving +24h target.
// The region's own clock offset, not Kampala's -- "resets at midnight" has
// to mean midnight where the member lives. Mirrors tzOffMs() in server.js.
function tzOffMs(){ const f = typeof STATE !== 'undefined' && STATE && STATE.fx && STATE.fx.tzMin; const m = (f !== false && f != null) ? f : (REGION && REGION.utcOffsetMin); return (m == null ? 180 : Number(m)) * 60000; }
// Self-terminating, same idiom as startPlanCountdowns(): the tick just stops
// itself once #checkinBtn's countdown attribute is gone (sheet closed or
// re-rendered), no separate close-hook needed. Once the cooldown genuinely
// reaches zero, flips the button live to its claimable state -- no manual
// refresh/reopen needed to see the app catch up.
var _checkinCountdownTimer = null;


function recordsRowAmount(t){
  if (t.displayAmount !== undefined && t.displayAmount !== null) return Number(t.displayAmount) || 0;
  if ((Number(t.amount) || 0) === 0 && t.description && (t.type === 'deposit' || t.type === 'withdraw')) {
    // The currency label the SERVER wrote into this description, which is
    // the member's own region's -- "UGX" for Uganda, "KES" for Kenya. Any
    // 2-to-6-letter label is accepted rather than only the region's current
    // one, so a row written before an admin relabelled the currency still
    // reads. Fixed "UGX" here would have made every non-Ugandan row show 0.
    const m = String(t.description).match(/\b[A-Z]{2,6}\s*([\d,]+(?:\.\d+)?)/);
    if (m) {
      const parsed = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(parsed)) return t.type === 'withdraw' ? -parsed : parsed;
    }
  }
  return Number(t.amount) || 0;
}

function cleanDesc(d){ return d || ''; }

// Manual (admin-number, SMS-matched) deposit collection -- PAY B, and the
// PAY A/PAY B choice screen itself -- was removed outright per owner
// instruction ("remove option for payment methods, remove manual payment
// in the whole codes... remove them all"). Automatic recharge is now the
// only deposit path: one screen, no method choice to make.
// Figures the way the PersonalCare screens print them: the currency, one space, the plain number (no thousands commas, no trailing zeros).
function ckNum(n){ const v = Math.round((Number(n) || 0) * 100) / 100; return String(v); }
function ckMoney(n){ return cur() + ' ' + ckNum(n); }
// "16-10-2026 07:29:40": day-month-year, then the clock with seconds.
function ckStamp(ts){
  if (!ts) return '';
  const ms = typeof ts === 'object' && ts.seconds ? ts.seconds * 1000 : new Date(ts).getTime();
  if (!ms || isNaN(ms)) return '';
  const d = new Date(ms), p = n => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
window.openDepositSheet = function(){
  const s = STATE.settings || {};
  if (s.depositAvailable === false) return notify('Deposits are not available right now.');
  openDepositFormSheet();
};
var _depChosenAmount = 0;
function openDepositFormSheet(){
  const s = STATE.settings || {};
  _depChosenAmount = 0;
  const min = Number(s.minDeposit) || 0;
  const bal = (STATE.account && STATE.account.walletBalance) || 0;
    // Owner: PersonalCare offers ONE method, Pay -C, so there is nothing to mark HOT.
  const hotKey = '';
  const hot = '<svg class="ck-hot" viewBox="0 0 64 63" aria-hidden="true"><path fill="#fff" fill-rule="evenodd" d="M31.6 62.0C29.8 61.9 30.2 62.1 26.1 58.1L22.5 54.5L17.5 54.5C12.6 54.5 12.6 54.5 12.2 54.3C12.0 54.1 11.6 54.0 11.3 53.9C10.8 53.7 10.6 53.6 10.1 53.0C9.7 52.6 9.4 52.2 9.4 52.1C9.3 52.0 9.3 51.6 9.2 51.4C9.1 51.1 9.1 48.9 9.1 46.2C9.1 42.2 9.1 41.4 8.9 41.1C8.8 40.9 7.7 39.7 5.6 37.5C2.4 34.3 2.0 33.9 1.3 32.6C1.1 32.2 1.0 30.8 1.2 30.2C1.3 30.0 1.4 29.7 1.6 29.5C1.7 29.3 1.9 28.9 2.0 28.7C2.1 28.4 2.7 27.7 5.5 24.9C8.3 22.1 8.9 21.4 9.0 21.1C9.1 20.9 9.1 18.6 9.1 16.0C9.1 10.0 9.1 9.7 10.1 9.1C10.3 9.0 10.8 8.7 11.1 8.5L11.6 8.2L17.0 8.1C19.9 8.1 22.4 8.0 22.4 8.0C22.4 8.0 23.9 6.5 25.8 4.6C28.2 2.2 29.2 1.2 29.6 1.1C30.0 0.9 30.3 0.6 30.3 0.2C30.3 0.0 30.3 0.0 32.2 0.0C34.1 0.0 34.1 0.0 34.3 0.3C34.7 0.9 41.8 7.8 42.1 7.9C42.4 8.1 43.3 8.1 47.7 8.1C51.9 8.1 52.9 8.1 53.1 8.2C53.5 8.4 54.9 9.9 55.0 10.2C55.1 10.4 55.1 10.8 55.1 11.1C55.1 11.5 55.2 11.8 55.3 12.0C55.4 12.3 55.4 12.7 55.5 16.5C55.5 22.0 55.1 21.1 58.8 24.9C60.4 26.4 61.8 28.0 62.0 28.2C62.1 28.4 62.4 28.8 62.5 28.9C62.8 29.2 63.0 29.7 63.0 30.2C63.0 30.3 63.1 30.7 63.2 30.9C63.5 31.4 63.5 31.4 63.3 31.7C63.1 31.9 63.0 32.3 62.9 32.6C62.7 33.2 62.7 33.3 59.1 36.9L55.5 40.5L55.5 45.6C55.5 50.8 55.5 50.8 55.1 51.4C54.9 51.8 54.6 52.3 54.5 52.5C54.3 52.7 54.0 53.1 53.9 53.3C53.6 53.8 53.2 54.0 52.0 54.1C51.5 54.1 51.0 54.2 50.8 54.3C50.5 54.5 50.1 54.5 46.4 54.5C42.1 54.5 42.1 54.5 41.2 55.0C41.0 55.0 39.4 56.6 37.5 58.4C34.1 61.8 33.8 62.1 33.0 62.1C32.9 62.1 32.3 62.0 31.6 62.0ZM33.7 36.9C34.7 36.9 34.7 36.9 35.1 36.5C35.3 36.4 35.7 36.2 35.9 36.1C36.3 36.0 36.6 35.8 37.2 35.2C37.9 34.5 37.9 34.5 38.0 33.9C38.1 33.5 38.2 33.1 38.4 32.8C38.7 32.3 38.7 30.9 38.4 30.1C38.3 29.8 38.2 29.3 38.2 29.0C38.2 28.3 37.9 27.8 36.9 26.8C36.3 26.3 36.0 26.1 35.7 26.0C35.5 25.9 35.1 25.8 34.9 25.7C34.7 25.5 34.4 25.4 34.0 25.4C33.6 25.4 33.1 25.3 32.9 25.2C32.5 25.1 32.4 25.1 32.1 25.2C32.0 25.2 31.6 25.4 31.4 25.5C31.1 25.6 30.5 25.8 30.1 25.9C29.2 26.2 28.7 26.6 27.9 27.8C27.4 28.5 27.4 28.6 27.4 29.0C27.5 29.3 27.4 29.6 27.3 29.9C27.1 30.4 27.1 30.7 27.1 32.0C27.1 33.6 27.1 33.6 27.6 34.3C27.9 34.7 28.1 35.0 28.2 35.0C28.3 35.0 28.8 35.5 29.1 35.9C29.4 36.3 32.1 37.2 32.5 37.0C32.6 37.0 33.1 37.0 33.7 36.9ZM17.8 36.6C18.0 36.3 18.1 36.1 18.1 34.4C18.2 32.1 18.1 32.2 19.8 32.2C21.7 32.3 21.7 32.4 21.8 34.8C21.9 37.0 21.8 36.9 23.6 36.9C25.2 36.8 25.2 37.0 25.2 34.4C25.3 31.2 25.2 26.0 25.1 25.7C24.9 25.5 24.5 25.4 23.4 25.4C22.5 25.4 22.5 25.4 22.2 25.7C21.9 26.0 21.7 26.7 21.8 27.6C21.9 29.0 21.4 29.4 19.7 29.5C19.1 29.5 18.6 29.5 18.5 29.4C18.2 29.2 18.1 28.7 18.1 27.6C18.1 25.6 18.0 25.4 16.5 25.4C15.3 25.4 14.9 25.6 14.6 26.1C14.4 26.4 14.4 26.8 14.4 31.1C14.5 35.8 14.5 35.8 14.7 36.2C15.1 36.8 15.2 36.9 16.5 36.9C17.6 36.9 17.6 36.8 17.8 36.6ZM46.0 36.6C46.2 36.4 46.2 36.2 46.2 32.9C46.2 30.4 46.2 29.2 46.3 29.0C46.5 28.4 46.8 28.3 48.0 28.2C49.4 28.2 49.6 28.1 49.7 27.8C50.0 27.3 49.9 25.8 49.6 25.5C49.6 25.4 49.4 25.4 49.3 25.4C49.2 25.4 47.1 25.4 44.6 25.4C40.2 25.5 40.2 25.5 39.8 25.7C39.2 26.0 39.1 26.3 39.1 27.0C39.1 27.6 39.3 28.1 39.6 28.1C39.7 28.2 40.3 28.2 41.0 28.2C42.2 28.3 42.3 28.3 42.6 28.7C42.7 28.9 42.8 29.3 42.8 32.7C42.8 34.8 42.9 36.5 42.9 36.6C43.1 36.8 43.5 36.9 44.6 36.9C45.7 36.9 45.8 36.8 46.0 36.6ZM31.9 33.9C31.0 32.9 30.4 31.7 30.5 30.8C30.6 30.1 31.1 29.0 31.5 28.6C31.9 28.2 32.5 28.2 33.1 28.4C33.4 28.5 33.6 28.6 33.9 28.5C34.5 28.5 34.7 28.7 35.0 29.7C35.1 30.3 35.1 30.5 35.0 31.0C35.0 31.3 34.9 31.8 34.9 32.2C34.9 32.8 34.8 33.2 34.4 33.5C34.2 33.8 32.8 34.5 32.6 34.5C32.6 34.5 32.2 34.2 31.9 33.9Z"/></svg>';
  openSheet('Deposit', `<div class="ck-dep">
    <div class="ck-card ck-amtcard">
      <div class="ck-balrow"><span>Available：</span><b>${esc(cur())}</b><i id="depBalance">${esc(numGroup(0, true))}</i></div>
      <label class="ck-amtbox"><b>${esc(cur())}</b><input id="depAmount" type="text" inputmode="numeric" maxlength="9" placeholder="Please enter the Deposit amount" oninput="this.value=this.value.replace(/[\\s,]/g,'');syncDepositQuickAmt()" autocomplete="off"></label>
    </div>
    <div class="ck-card ck-numcard"${isForeign() ? ' style="display:none"' : ''}>
      <label class="ck-numlbl" for="depPhone">Payment Number</label>
      <label class="ck-amtbox ck-numbox"><b>${esc(dialPlus())}</b><input id="depPhone" name="dep_msisdn" type="text" inputmode="numeric" maxlength="14" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" data-lpignore="true" data-1p-ignore data-form-type="other" placeholder="e.g. 0700 000 000" value="${esc(depDefaultPhone())}" oninput="this.value=this.value.replace(/[^0-9 ]/g,'');syncDepositNet()"></label>
      <div class="ck-nets" id="depNets">
        <button type="button" data-n="MTN Mobile Money" onclick="pickDepNet(this)">MTN Mobile Money</button>
        <button type="button" data-n="Airtel Money" onclick="pickDepNet(this)">Airtel Money</button>
      </div>
      <p class="ck-numnote">The mobile money prompt is sent to this number.</p>
    </div>
    <div class="ck-card ck-pays" id="depPays">
      ${(isForeign() ? [] : ['C']).map((k, i) => `<button type="button" data-m="${k}" class="${i === 0 ? 'on' : ''}${k === hotKey ? ' hot' : ''}" onclick="pickPayLabel(this)">${k === hotKey ? hot : ''}<span>${esc(mwpGatewayName())}</span></button>`).join('')}
    </div>
    <button class="ck-pay" id="depSubmitBtn" type="button" onclick="submitDeposit()">Pay 0</button>
    <div class="ck-notes">
      <p class="b">The minimum deposit amount is ${esc(cur())} ${esc(ckNum(min))}</p>
      <p class="b">Recharge time 7 x 24 hours</p>
      <p class="r">Please do not disclose your app password to anyone</p>
      <p class="r">Please be sure to complete your deposit within the app; do not transfer funds to anyone who calls you</p>
      <p class="r">If you encounter any issues during the deposit process, please contact customer service immediately</p>
    </div>
  </div>`);
  $('sheetBg').classList.add('ck-dep-page');
  syncDepositNet();
  _mwp.method = isForeign() ? 'MANUAL' : 'C'; _mwp.group = isForeign() ? 'manual' : 'gw'; mwpPaintMethods();
  { const b = $('depBalance'); if (b) { b._v = 0; ckTween(b, Number(bal) || 0, v => numGroup(v, true), ckBalanceMs()); } }
}
// The deposit number starts as the member's own number (they can change it to any mobile money number) and the provider is picked from its
// first digits: MTN 77 / 78 / 76 / 39, Airtel 70 / 75 / 74 / 73 / 20. A number that says nothing leaves both unpicked, and Pay asks.
function depDefaultPhone(){
  const local = localDigits((STATE.account || {}).phone || '');
  return local ? '0' + local : '';
}
function depNetFor(raw){
  const local = localDigits(raw) || String(raw || '').replace(/\D/g, '').replace(/^0+/, '');
  const two = local.slice(0, 2);
  if (['77', '78', '76', '39'].includes(two)) return 'MTN Mobile Money';
  if (['70', '75', '74', '73', '20'].includes(two)) return 'Airtel Money';
  return '';
}
window.syncDepositNet = function(){
  const box = $('depPhone'), nets = $('depNets'); if (!box || !nets) return;
  const want = depNetFor(box.value);
  if (want) nets.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.n === want));
};
window.pickDepNet = function(btn){
  const nets = $('depNets'); if (!nets) return;
  nets.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
};
// PAY-A / PAY-B / PAY-C are one gateway, three labels: the choice is only
// the highlight, nothing else reads it.
window.pickPayLabel = function(btn){
  _mwp.group = btn && btn.dataset.g === 'manual' ? 'manual' : 'gw';
  _mwp.method = _mwp.group === 'manual' ? 'MANUAL' : 'C';
  mwpMark(); mwpApply();
};
var _cardChosenAmount = 0;
window.syncCardQuickAmt = function(){
  const val = parseMoneyInput(($('cardAmount') || {}).value);
  _cardChosenAmount = val;
  const chips = $('cardChips');
  if (chips) chips.querySelectorAll('.dep-chip').forEach(btn => btn.classList.toggle('sel', Number(btn.dataset.amt) === val));
};
// Owner: cards go through MarzPay's own hosted gateway, so this leaves the
// app entirely (window.location.href, a full navigation -- there is no
// modal/iframe checkout to stay inside). Unlike Mobile Money, the app
// itself is gone from memory the instant that navigation happens, so
// _depActiveDepositId-style in-memory tracking (the pattern the Mobile
// Money status modal uses) cannot survive it -- the pending deposit id has
// to be written somewhere that outlives a full page reload. localStorage
// is that place; resumePendingCardDeposit() (called from enterApp() on
// every app open) is what picks it back up once the member returns from
// MarzPay's page, however many minutes or app-relaunches later that is.
var CARD_DEPOSIT_STORAGE_KEY = 'personalcare_pending_card_deposit';
// Called once per app open (see enterApp()). Fire-and-forget: nothing else
// on screen depends on this resolving, and a member with no pending card
// payment (the overwhelming common case) pays for one harmless, near-instant
// localStorage read and nothing more.
async function resumePendingCardDeposit(){
  let depositId;
  try { depositId = localStorage.getItem(CARD_DEPOSIT_STORAGE_KEY); } catch (e) { return; }
  if (!depositId) return;
  // Used to be a single check-and-forget: if the webhook had not landed in
  // the exact instant the member reopened the app, they saw nothing until
  // the NEXT full app open. Poll for a short window instead, same shape and
  // cadence as pollUsdtDepositStatus() -- a webhook landing a few seconds
  // late (the common case; it is a real network round trip on MarzPay's
  // side) now still surfaces here instead of silently waiting for a restart.
  var attempts = 0;
  var timer = setInterval(async function(){
    attempts++;
    try {
      // Same status route Mobile Money already polls -- it resolves purely
      // off dep.marzTxUuid/dep.status, never anything MoMo-specific, so a
      // card deposit's own row is invisible to it by nothing more than
      // coincidence of shape, not a special case that had to be added.
      const r = await post('/deposit/marzpay/status', { depositId: depositId });
      if (r.status === 'success' && r.state === 'matched') {
        clearInterval(timer);
        try { localStorage.removeItem(CARD_DEPOSIT_STORAGE_KEY); } catch (e) {}
              notify('Card payment completed! Credited to your balance.');
        await refreshTransactionsCache();
        if (STATE.page === 'home') renderHome();
        return;
      }
      if (r.status === 'success' && r.state === 'failed') {
        clearInterval(timer);
        try { localStorage.removeItem(CARD_DEPOSIT_STORAGE_KEY); } catch (e) {}
        notify(r.message || 'The card payment did not complete.');
        return;
      }
    } catch (e) {}
    // Still pending after 6 tries (~30s): leave the key in place. The next
    // full app open re-runs this same check, and the server-side
    // reconcilePendingDeposits() sweep keeps retrying independently of
    // whether the member is even looking at the app -- never declared
    // failed just because it has not resolved within this one window.
    if (attempts >= 6) clearInterval(timer);
  }, 5000);
}
// The chip values still come from the live product prices (owner: "juck put
// quick amounts basing on products prices"), so they stay correct when
// products are repriced, only the chip's LOOK follows the mockup now.
//
// inputId picks which panel these chips belong to: Mobile Money's #depChips
// feeds #depAmount, Card's #cardChips feeds #cardAmount. A tap used to
// always write into #depAmount regardless of which panel was actually
// open, so tapping a quick amount on the Card tab silently updated the
// OTHER, hidden field and did nothing visible on screen. Each chip now
// carries its own target, and _chosenAmountFor()/pickDepositAmount() below
// route to the right field/chip-group instead of assuming Mobile Money.
function depositChipsHtml(s, inputId){
  const amounts = Array.from(new Set((STATE.products || [])
    .map(p => Number(p.price) || 0)
    .filter(p => p >= (Number(s.minDeposit) || 0))))
    .sort((a, b) => a - b)
    .slice(0, 6);
  const chosen = _chosenAmountFor(inputId);
  return amounts.map(a =>
    `<button type="button" class="dep-chip${a === chosen ? ' sel' : ''}" data-amt="${a}" onclick="pickDepositAmount(${a},'${inputId}')">${numGroup(a, false)}</button>`
  ).join('');
}
function _chosenAmountFor(inputId){
  return inputId === 'cardAmount' ? _cardChosenAmount : _depChosenAmount;
}
window.pickDepositAmount = function(amt, inputId){
  const el = $(inputId || 'depAmount');
  if (el) el.value = amt;
  if (inputId === 'cardAmount') syncCardQuickAmt();
  else syncDepositQuickAmt();
};
function syncDepositQuickAmt(){
  // Deposit.dc.html's own chip grid (#depChips/.dep-chip) is the only chip
  // row left. The second branch here highlighted the older .quick-amt row on
  // the two "Recharge" screens, and both of those screens are gone.
  const val = parseMoneyInput(($('depAmount') || {}).value);
  _depChosenAmount = val;
  const payBtn = $('depSubmitBtn');
  if (payBtn && !payBtn.disabled) ckTween(payBtn, val > 0 ? val : 0, v => 'Pay ' + numGroup(Math.round(v), false), ckBalanceMs());
  const chips = $('depChips');
  if (chips) chips.querySelectorAll('.dep-chip').forEach(btn => btn.classList.toggle('sel', Number(btn.dataset.amt) === val));
}
// Live deposit-status modal -- reuses the .chest-modal-bg/.chest-modal dark/
// centered/thin pop-up convention. Opens the instant a recharge is accepted
// and updates in place as pollDepositStatus() resolves, instead of just a
// toast + silent background poll. No outside-tap-to-close while pending
// (a real operation is in flight); the Close button only appears once
// resolved (or once the poll gives up), matching the app's own established
// pattern of only offering Close on a settled dialog state.
window.openDepositStatusModal = function(amount, phone, network){
  setDepositStatusPending(amount, phone, network);
  $('depStatusBg').classList.add('show');
  document.body.classList.add('deposit-status-open');
  lockBodyScroll();
  // Back closes this page (see closeTopDialog) instead of leaving the app. When the deposit sheet's own history entry is still being
  // taken away (closeSheet called history.back() a moment ago), the popstate for that does the push (closeTopDialog); pushing here too
  // would be popped by that same back() and leave a stale sheet entry behind. A timer makes sure an entry exists either way.
  if (!(history.state && history.state.sheet)) dlgOpened();
  setTimeout(() => { if ($('depStatusBg') && $('depStatusBg').classList.contains('show') && !(history.state && history.state.dlg)) dlgOpened(); }, 700);
};
window.closeDepositStatusModal = function(goHome){
  // Cancels the success screen's own auto-redirect countdown if the member
  // taps Close/Back before it fires on its own -- otherwise the timer would
  // still be alive and try to close (or navigate) a modal that is already
  // closed, moments later.
  if (_depSuccessRedirectTimer) { clearInterval(_depSuccessRedirectTimer); _depSuccessRedirectTimer = null; }
  $('depStatusBg').classList.remove('show');
  document.body.classList.remove('deposit-status-open');
  unlockBodyScroll();
  dlgClosed();
  if (goHome === true && STATE.page !== 'home') { try { navigatePage('home'); } catch (_) {} }
};
// ── ONE STATUS REQUEST AT A TIME ──
// Owner: "add a button saying verify, so one can tap it but it should not
// stop autopolling, also they should not call at the same time to strike api
// of payment provider."
//
// /deposit/marzpay/status makes the server ask the payment provider about
// this transaction, so two of them firing together is two hits on the
// provider for one answer -- and the manual Verify tap is, by design, most
// likely to happen exactly while the 3s autopoll is mid-request.
//
// This is a single-flight, not a mutex: a caller arriving while a request is
// already out gets the SAME promise back rather than being refused or made to
// start a second one. So the member's tap is never ignored (they still get an
// answer, the one already on its way), the autopoll is never interrupted, and
// the provider is never asked twice at once. It also means both callers may
// resolve on the same response, which is why applyDepositStatusResult() below
// has to be idempotent.
var _depStatusInflight = null;
var _depActiveDepositId = null;
var _depPollDone = false;
var _depPendingAmount = 0;
// Long enough that hammering the button cannot turn into a burst of provider
// calls, short enough that a member watching the screen can re-check when the
// prompt actually lands on their phone.
var DEP_VERIFY_COOLDOWN_MS = 2500;
function depositStatusCheck(depositId){
  if (_depStatusInflight) return _depStatusInflight;
  // post() resolves to {status:'error'} rather than rejecting (see api()), so
  // this promise never rejects and the finally always clears the slot.
  _depStatusInflight = post('/deposit/marzpay/status', { depositId })
    .finally(() => { _depStatusInflight = null; });
  return _depStatusInflight;
}
// The autopoll's own request: asks the server to HOLD the answer for a few seconds while it is watching the payment (server.js waitDepositSettled),
// so "paid" arrives the moment PesaJet confirms instead of at the next tick. Deliberately NOT shared with depositStatusCheck(): a Verify tap must
// never be made to wait behind a held request. A server that does not hold simply answers at once and the loop's own pacing takes over.
var DEP_HOLD_MS = 8000;
function depositStatusHold(depositId){
  return post('/deposit/marzpay/status', { depositId, waitMs: DEP_HOLD_MS });
}
// The single place that decides what a status response MEANS, shared by the
// autopoll and the Verify button so the two can never disagree about the same
// payload. Returns true once the deposit has settled.
async function applyDepositStatusResult(r){
  if (_depPollDone) return true;
  if (!r || r.status !== 'success') return false;
  if (r.state === 'matched') {
    _depPollDone = true;
    setDepositStatusSuccess();
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    return true;
  }
  if (r.state === 'failed') {
    _depPollDone = true;
    setDepositStatusFailed(r.message);
    await refreshTransactionsCache();
    return true;
  }
  return false;
}
// Which of the two buttons the current state offers. Verify stays available
// in the "still processing" state as well as while pending -- that state is
// the autopoll giving up on its 60s budget, NOT the payment being over, so
// taking the one control that can still resolve it away at exactly that
// moment would be backwards.
function setDepButtons(showVerify, showClose){
  const v = $('depVerifyBtn'), c = $('depStatusCloseBtn');
  if (v) { v.style.display = showVerify ? 'block' : 'none'; v.disabled = false; v.textContent = 'Verify'; }
  if (c) { c.style.display = showClose ? 'block' : 'none'; c.setAttribute('onclick', 'closeDepositStatusModal(' + (c.textContent === 'Back to Home') + ')'); }
}
window.verifyDepositNow = async function(){
  const btn = $('depVerifyBtn');
  if (!_depActiveDepositId || _depPollDone || !btn || btn.disabled) return;
  btn.disabled = true; btn.textContent = 'Checking…';
  const settled = await applyDepositStatusResult(await depositStatusCheck(_depActiveDepositId));
  if (settled) return;                       // setDep* already reset the buttons
  notify('Not confirmed yet. Approve the payment prompt on your phone, then tap Verify again.');
  // The cooldown runs from the ANSWER, not the tap, so a slow provider does
  // not let taps queue up behind it.
  setTimeout(() => {
    if (_depPollDone) return;
    const b = $('depVerifyBtn');
    if (b) { b.disabled = false; b.textContent = 'Verify'; }
  }, DEP_VERIFY_COOLDOWN_MS);
};
function setDepositStatusPending(amount, phone, network){
  if (_depSuccessRedirectTimer) { clearInterval(_depSuccessRedirectTimer); _depSuccessRedirectTimer = null; }   // an old success countdown must not close this new page
  $('depStatusIcon').className = 'dep-status-icon';
  $('depStatusIcon').innerHTML = DEPOSIT_POLL_FLOW;
  $('depStatusTitle').textContent = 'Processing your deposit';
  // Owner asked for the specifics shown here, not a generic message --
  // the actual number the prompt was sent to and the actual amount.
  const displayPhone = cleanPhone(phone) || (dialPlus() + String(phone || '').replace(/\D/g, ''));
  // Owner: "put another statement, that dial *165# to approve, this is
  // just a fallback bro because a payment prompt can come or it may fail
  // and one may dial *165# so he see pending approval" -- the USSD push
  // prompt itself can fail to arrive (a real, common MoMo gap, not
  // specific to this app), so a member staring at a prompt that never
  // shows up needs a way out other than waiting. Dialling the network's
  // own money menu surfaces the same pending collection request for
  // manual approval there instead. Network-specific -- *165# is MTN
  // Mobile Money's own menu, *185# is Airtel Money's; showing the wrong
  // one would send a member down a dead end. Round 145 dropped the
  // network selector from PAY A's own form (the gateway detects it
  // instead), so `network` is no longer reliably known here -- show both
  // codes rather than guessing.
  const ussd = network === 'Airtel Money' ? '*185#' : (network === 'MTN Mobile Money' ? '*165#' : '*165# (MTN) or *185# (Airtel)');
  _depPendingAmount = Number(amount) || 0;
  // Owner's own four steps, verbatim. Numbered because they are a sequence
  // with one thing for the member to DO in the middle of it -- the previous
  // single paragraph buried "approve it on your phone" mid-sentence between
  // two facts, which is the one line that actually needed to be found.
  //
  // esc() on both interpolations: the amount is ours, but the phone number is
  // whatever was typed into the form, and this is innerHTML now.
  $('depStatusBody').innerHTML =
    '<ol class="pay-steps">'
    + '<li>A payment request for ' + esc(fmtUGX(amount)) + ' has been sent to ' + esc(displayPhone) + '.</li>'
    + '<li>Check your phone for the payment prompt.</li>'
    + '<li>Approve the payment to complete your deposit.</li>'
    + '<li>Your balance will be updated automatically once the payment is confirmed.</li>'
    + '</ol>'
    // Kept from the earlier round, and deliberately NOT dropped when the four
    // steps replaced the old paragraph. Owner, when it was added: "put another
    // statement, that dial *165# to approve, this is just a fallback bro
    // because a payment prompt can come or it may fail and one may dial *165#
    // so he see pending approval." The push prompt genuinely does fail to
    // arrive sometimes -- a real MoMo gap, not something this app causes --
    // and without this a member is left staring at step 2 with nothing to do.
    + '<p class="pay-note">If the prompt does not come up, dial ' + esc(ussd)
    + ' on that phone to find and approve the pending payment yourself.</p>';
  // Owner: "remove verify button, so this is automatic verification" -- the
  // autopoll (pollDepositStatus() below) already checks on its own; a manual
  // Verify tap next to it was a second way to do the same thing, not a
  // needed one. Neither button shows while pending now -- purely automatic,
  // nothing for the member to do but wait.
  setDepButtons(false, false);
}
// (Confetti and sparkles were removed on the owner's request: success is shown by the tick drawing itself, see playStatusIcon.)
var _depSuccessRedirectTimer = null;
function setDepositStatusSuccess(){
  $('depStatusIcon').className = 'dep-status-icon success';
  // The owner's own artwork, cut out of the images he supplied.
  playStatusIcon($('depStatusIcon'), 'ok');
  // Owner: "let me think that on payment success it says congratulations
  // payment has been received {added to your wallet} redirecting back home
  // in 5 seconds or you can say so back the button should be available."
  $('depStatusTitle').textContent = 'Congratulations!';
  // Names the actual figure when it is known (it always is on the automatic
  // path, since the pending state set it moments earlier) and falls back to
  // wording that reads properly without one -- the manual-deposit path lands
  // here from handleManualDepositStatusResult() without ever showing pending.
  // brandName(), not the literal: the app's name is admin-settable.
  const amountLine = _depPendingAmount
    ? 'Payment received — ' + esc(fmtUGX(_depPendingAmount)) + ' has been added to your wallet.'
    : 'Payment received — your deposit has been added to your ' + esc(brandName()) + ' wallet.';
  $('depStatusBody').innerHTML = '<p>' + amountLine + '</p><p class="pay-note" id="depRedirectCountdown"></p>';
  // Close doubles as "Back to Home" here -- available immediately so a
  // member who does not want to wait the 5 seconds out can leave right
  // away, exactly as asked ("or you can say so back the button should be
  // available"). The countdown auto-fires the identical action if they
  // don't tap it first.
  const c = $('depStatusCloseBtn');
  if (c) c.textContent = 'Back to Home';
  setDepButtons(false, true);
  let secondsLeft = 5;
  const tick = () => {
    const el = $('depRedirectCountdown');
    if (el) el.textContent = 'Returning to Home in ' + secondsLeft + '…';
    if (secondsLeft <= 0) {
      if (_depSuccessRedirectTimer) { clearInterval(_depSuccessRedirectTimer); _depSuccessRedirectTimer = null; }
      closeDepositStatusModal(true);
      return;
    }
    secondsLeft--;
  };
  if (_depSuccessRedirectTimer) clearInterval(_depSuccessRedirectTimer);
  tick();
  _depSuccessRedirectTimer = setInterval(() => { if (!document.hidden) tick(); }, 1000);   // the countdown waits while the app is in the background
}
function setDepositStatusFailed(msg){
  $('depStatusIcon').className = 'dep-status-icon failed';
  // Owner sent two reference icon styles for this state and said "pick any
  // of the 2, I said signs not words" -- an exclamation mark, not the X this
  // used to draw. Kept the same soft-fill-circle-plus-stroke treatment
  // setDepositStatusSuccess()'s own checkmark right above already uses
  // (same --snow-wine-soft/--snow-wine tokens this circle already had) --
  // only the mark inside changed, matching image 2's outlined style over
  // image 3's solid-filled one, for visual consistency with that sibling.
  playStatusIcon($('depStatusIcon'), 'fail');
  $('depStatusTitle').textContent = 'Payment not completed';
  // Owner asked for "due to insufficient funds" here -- checked against
  // MarzPay's own integration guide first rather than guessing at a field
  // name: a collection that fails after being accepted carries no reason at
  // all in MarzPay's documented response/webhook shapes, only a terminal
  // status (see server.js's DEPOSIT_FAILED_MSG, and its own long comment,
  // for the full citation). Naming ONE specific cause here would be a
  // fabricated claim this app has no way to know is true -- this instead
  // lists the real, plausible causes without asserting which one it was.
  // `msg` is server-supplied on the normal path; this fallback only fires
  // for a purely client-side failure that never reached the server at all.
  $('depStatusBody').innerHTML = '<p>' + esc(msg
    || 'This deposit did not go through. This can happen if you did not approve the prompt in time, cancelled it, or had insufficient funds. Your ' + brandName() + ' balance has not changed.') + '</p>';
  // Undoes setDepositStatusSuccess()'s own "Back to Home" relabel -- this
  // button means plain Close here, on a modal a later deposit attempt can
  // reuse without a fresh page load in between.
  const cf = $('depStatusCloseBtn'); if (cf) cf.textContent = 'Close';
  setDepButtons(false, true);
}
function setDepositStatusUnknown(){
  $('depStatusIcon').className = 'dep-status-icon';
  $('depStatusIcon').innerHTML = DEPOSIT_POLL_FLOW;
  $('depStatusTitle').textContent = 'Still waiting for the provider';
  $('depStatusBody').innerHTML = '<p>The payment has not been confirmed yet, and nothing is lost. '
    + 'If it goes through, your balance updates on its own automatically, '
    + 'or look under Transaction Statement later to check.</p>';
  const cu = $('depStatusCloseBtn'); if (cu) cu.textContent = 'Close';
  // Verify removed here too (see setDepositStatusPending's own comment) --
  // this is the same automatic wait, just past the autopoll's own 60s
  // budget. Close is the only control: a way off the screen, not a way to
  // ask again by hand.
  setDepButtons(false, true);
}
// The grey "Loading" state of a Pay button (a 12-spoke spinner and the word), restored to its own label afterwards.
function ckPayLoading(btn, on, label){
  if (!btn) return;
  { const sl = btn.closest && btn.closest('.ck-slide'); if (sl) { sl.classList.toggle('ld', !!on); if (!on) slideReset(sl); } }
  if (on) {
    if (btn._raf) { cancelAnimationFrame(btn._raf); btn._raf = 0; }   // a count-up still running must not write its figure over "Loading"
    btn.disabled = true; btn.classList.add('ck-pay-ld');
    btn.innerHTML = '<svg class="ck-pay-sp" viewBox="0 0 24 24" aria-hidden="true">' + Array.from({ length: 12 }, (_, i) => `<line x1="12" y1="2.6" x2="12" y2="7.2" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity="${(0.16 + 0.84 * (i + 1) / 12).toFixed(2)}" transform="rotate(${i * 30} 12 12)"/>`).join('') + '</svg>Loading';
  } else {
    btn.disabled = false; btn.classList.remove('ck-pay-ld'); btn.textContent = label; btn._v = parseMoneyInput(label);
  }
}
// ── SLIDE TO PAY ──
// The Pay button on Deposit is a slider (owner: "make when one can slide to right of that pay button to proceed"): drag the round knob from the left
// to the right end and the payment starts; let go early and it springs back. Enter / Space on the knob does the same for keyboards.
var _slideBusy = false;
function slideSet(sl, x, animate){
  const k = sl.querySelector('.ck-knob'), f = sl.querySelector('.ck-fill'); if (!k) return;
  sl.classList.toggle('anim', !!animate);
  k.style.transform = 'translateX(' + x + 'px)';
  if (f) f.style.width = (x + k.offsetWidth + 4) + 'px';
  { const m = slideMax(sl); sl.style.setProperty('--p', m > 0 ? String(Math.min(1, x / m)) : '0'); }
}
function slideMax(sl){ const k = sl.querySelector('.ck-knob'); return Math.max(0, sl.clientWidth - (k ? k.offsetWidth : 0) - 8); }
function slideReset(sl){ if (sl) { slideSet(sl, 0, true); const f = sl.querySelector('.ck-fill'); if (f) f.style.width = '0'; } }
async function slideGo(sl){
  if (_slideBusy || !sl || sl.classList.contains('ld')) { slideReset(sl); return; }
  _slideBusy = true;
  slideSet(sl, slideMax(sl), true);
  try { await window[sl.getAttribute('data-go') || 'submitDeposit'](); } catch (_) {} finally { _slideBusy = false; slideReset(sl); }
}
(function(){
  let drag = null;
  document.addEventListener('pointerdown', e => {
    const k = e.target && e.target.closest ? e.target.closest('.ck-knob') : null; if (!k) return;
    const sl = k.closest('.ck-slide'); if (!sl || sl.classList.contains('ld') || _slideBusy) return;
    drag = { sl, k, x0: e.clientX, max: slideMax(sl), x: 0 };
    try { k.setPointerCapture(e.pointerId); } catch (_) {}
    sl.classList.add('drag'); e.preventDefault();
  });
  document.addEventListener('pointermove', e => {
    if (!drag) return;
    drag.x = Math.max(0, Math.min(drag.max, e.clientX - drag.x0));
    slideSet(drag.sl, drag.x, false); e.preventDefault();
  }, { passive: false });
  const end = () => {
    if (!drag) return;
    const d = drag; drag = null; d.sl.classList.remove('drag');
    if (d.max > 0 && d.x >= d.max * 0.88) slideGo(d.sl); else slideReset(d.sl);
  };
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', end);
  document.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('ck-knob')) { e.preventDefault(); slideGo(e.target.closest('.ck-slide')); }
  });
})();

/* ====================== TAP DUEL ======================
   Two members, the same stake, the same round length. The server pairs them, counts 3-2-1, and for the length of the round each one taps the big circle.
   The most taps takes both stakes (less the owner's fee on the loser's). The server counts the taps it is told about (never more than a person can tap), so
   everything on screen about the OTHER player comes from /duel/sync, about 4 times a second. The phone's own count is shown at once so a tap always feels instant. */
var _td = { open: false, cfg: null, tier: 0, secs: 0, seat: null, phase: 'lobby', poll: null, polling: false, taps: 0, shown: [0, 0], view: null, goAt: 0, endAt: 0, ref: 0, bestRtt: 1e9, raf: 0, hist: [], off: 0, offOk: false, samples: [], stamps: [], ack: 0, inflight: false, lastSend: 0, over: false, useStamps: false, stream: null, noStream: false,
  maxTps: 12, busy: false, toastT: null, lastCount: -1, cfgAt: 0, ignorePop: false, rulesOpen: false, balAt: 0 };
var _tdFabState = { shown: false };
var TD_ICON = {
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13.4 2 5 13.2h5.4L9.3 22 19 9.6h-5.6L13.4 2Z"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H18a1 1 0 0 1 1 1v2"/><path d="M3 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-3"/><path d="M21 9.5h-5a2.2 2.2 0 0 0 0 4.4h5a.5.5 0 0 0 .5-.5v-3.4a.5.5 0 0 0-.5-.5Z"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.2c-.8.4-1.2 1-1.2 1.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.6 1.6M9.5 2.8h5"/></svg>',
  users: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 20c.4-3.6 3-5.6 6.2-5.6s5.8 2 6.2 5.6"/><path d="M16.2 5.4a3.2 3.2 0 0 1 0 6.2M18 14.8c1.8.7 3 2.4 3.2 5.2"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="10.5" width="14" height="10" rx="2.6"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></svg>',
  trophy: '<svg viewBox="0 0 64 64" aria-hidden="true"><defs><linearGradient id="tdTg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe27a"/><stop offset=".55" stop-color="#ffb000"/><stop offset="1" stop-color="#e07b00"/></linearGradient></defs><path d="M18 8h28v14c0 9-6 15-14 15S18 31 18 22V8Z" fill="url(#tdTg)"/><path d="M18 12H8c0 9 4 15 11 16M46 12h10c0 9-4 15-11 16" fill="none" stroke="url(#tdTg)" stroke-width="4" stroke-linecap="round"/><path d="M28 37h8v8h-8z" fill="#e07b00"/><path d="M20 52h24l-2-7H22l-2 7Z" fill="url(#tdTg)"/><rect x="17" y="52" width="30" height="5" rx="2.5" fill="#c46800"/><path d="M24 11v11c0 4 2 7 5 8" fill="none" stroke="#fff" stroke-opacity=".55" stroke-width="2.6" stroke-linecap="round"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 5h11l-2 4 2 4H5"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.1"/><path d="M4 21c.5-4.5 4-7 8-7s7.5 2.5 8 7Z"/></svg>'
};
function tdFabSvg(){
  return '<span class="td-fab-ring"></span><span class="td-fab-core"><svg viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="tdFb" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#ffc21f"/><stop offset="1" stop-color="#ff8a00"/></linearGradient></defs>'
    + '<circle cx="9" cy="20" r="4.2" fill="#2de2ff"/><circle cx="31" cy="20" r="4.2" fill="#ff4d8d"/><circle class="td-fab-p1" cx="9" cy="20" r="4.2" fill="none" stroke="#2de2ff" stroke-width="1.6"/><circle class="td-fab-p2" cx="31" cy="20" r="4.2" fill="none" stroke="#ff4d8d" stroke-width="1.6"/>'
    + '<path d="M22.6 5 12.5 21.2h6.4L17 35l11-17.4h-6.6L22.6 5Z" fill="url(#tdFb)" stroke="#7a3d00" stroke-width=".9" stroke-linejoin="round"/></svg></span><i class="td-fab-tag">DUEL</i><b class="td-fab-live" style="display:none"></b>';
}
function ensureDuelFab(){
  var f = document.getElementById('duelFab'); if (f) return f;
  var app = $('app'); if (!app) return null;
  f = document.createElement('button'); f.id = 'duelFab'; f.type = 'button'; f.className = 'td-fab'; f.style.display = 'none'; f.setAttribute('aria-label', 'Tap Duel');
  f.onclick = function(){ tdOpen(); }; f.innerHTML = tdFabSvg(); app.appendChild(f); return f;
}
// On Home only, while the owner has Tap Duel on. Sits just above the Lucky Wheel icon (and drops into its place when the wheel is off).
function duelFabSync(){
  var f = ensureDuelFab(); if (!f) return;
  var c = _td.cfg, show = !!(c && c.enabled && STATE.page === 'home' && STATE.user);
  f.style.display = show ? '' : 'none';
  if (!show) return;
  var w = STATE.wheel; f.classList.toggle('low', !(w && w.enabled));
  var live = f.querySelector('.td-fab-live'), n = Number(c.online) || 0;
  live.style.display = n > 0 ? '' : 'none'; live.textContent = n > 99 ? '99+' : String(n);
}
async function loadDuelConfig(force){
  if (!STATE.user) return null;
  if (!force && _td.cfg && Date.now() - _td.cfgAt < 20000) { duelFabSync(); return _td.cfg; }
  var r = await api('/duel/config', { quiet: true });
  if (r.stale) return null;
  if (r.status === 'success') { _td.cfg = r; _td.cfgAt = Date.now(); }
  else if (!_td.cfg) _td.cfg = { enabled: false };
  duelFabSync();
  return _td.cfg;
}
window.loadDuelConfig = loadDuelConfig;

/* ---------- the page ---------- */
function tdEnsure(){
  var el = $('tdRoot'); if (el) return el;
  el = document.createElement('div'); el.id = 'tdRoot'; el.className = 'td-ov'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Tap Duel');
  el.innerHTML = '<div class="td-bg"><i class="td-glow a"></i><i class="td-glow b"></i></div>'
    + '<header class="td-top"><button type="button" class="td-ib" id="tdBack" aria-label="Back" onclick="tdBack()">' + TD_ICON.back + '</button>'
    + '<h2 class="td-title"><span class="td-title-ic">' + TD_ICON.bolt + '</span>Tap Duel</h2>'
    + '<div class="td-wal" id="tdWal">' + TD_ICON.wallet + '<b id="tdBal">0</b></div><button type="button" class="td-ib" id="tdHelp" aria-label="Rules" onclick="tdRules(true)">' + TD_ICON.help + '</button></header>'
    + '<main class="td-main" id="tdMain"></main><div class="td-toast" id="tdToast" role="status"></div><div class="td-rules" id="tdRules"></div>';
  document.body.appendChild(el); return el;
}
function tdMoney(n){ return numGroup(Number(n) || 0, false); }
function tdToast(msg){
  var t = $('tdToast'); if (!t) return; t.textContent = msg; t.classList.add('show');
  clearTimeout(_td.toastT); _td.toastT = setTimeout(function(){ t.classList.remove('show'); }, 2600);
}
function tdSetBal(v){
  if (typeof v === 'number' && STATE.account) { STATE.account.walletBalance = v; try { patchHomeBalances(); } catch (_) {} }
  var b = $('tdBal'); if (b) b.textContent = tdMoney((STATE.account || {}).walletBalance);
}
function tdAvatar(tag, cls){
  var h = 0, s = String(tag || ''); for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return '<span class="td-av ' + (cls || '') + '" style="--h:' + h + '">' + TD_ICON.person + '</span>';
}
window.tdOpen = async function(){
  var c = await loadDuelConfig(true);
  if (!c || !c.enabled) { tdFlash('Tap Duel is not available right now.'); return; }
  var el = tdEnsure(); _td.open = true; _td.seat = null; _td.phase = 'lobby'; tdSetBal();
  if (!_td.secs || (c.lengths || []).indexOf(_td.secs) < 0) _td.secs = (c.lengths || [])[Math.min(1, (c.lengths || []).length - 1)] || 20;
  if (_td.tier >= (c.tiers || []).length) _td.tier = 0;
  el.classList.add('show'); document.body.classList.add('td-open');
  try { if (history.state && history.state.td) history.replaceState({ td: 1 }, ''); else history.pushState({ td: 1 }, ''); } catch (e) {}
  if (c.active && c.active.seat) { _td.seat = c.active.seat; _td.tier = Math.max(0, (c.tiers || []).findIndex(function(t){ return t.stake === c.active.stake; })); _td.secs = c.active.seconds || _td.secs; tdStartPoll(); tdRender(); return; }
  tdRender();
};
function tdFlash(msg){ try { notify(msg); } catch (_) {} }
// Back closes the page and stays on Home; while waiting it backs out (the stake returns); once a round is on, it stays.
function tdLeave(fromPop){
  _td.open = false; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0;
  var el = $('tdRoot'); if (el) { el.classList.remove('show'); }
  document.body.classList.remove('td-open');
  if (!fromPop) { try { if (history.state && history.state.td) { _td.ignorePop = true; setTimeout(function(){ _td.ignorePop = false; }, 700); history.back(); } } catch (e) {} }
  loadDuelConfig(true).catch(function(){}); try { if (STATE.user) refreshAfterWithdraw(); } catch (_) {}
}
window.tdBack = function(){ if (!tdGuard()) return; tdLeave(false); };
// false = the member must stay (a round is running)
function tdGuard(){
  if (_td.rulesOpen) { tdRules(false); return false; }
  var p = _td.phase;
  if (p === 'searching') { tdCancel(true); return false; }
  if (p === 'countdown' || p === 'live' || p === 'settling') { tdToast('Finish the duel first'); return false; }
  return true;
}
function tdPop(){
  if (_td.ignorePop) { _td.ignorePop = false; return true; }
  if (!_td.open) return false;
  if (!tdGuard()) { try { history.pushState({ td: 1 }, ''); } catch (e) {} return true; }
  tdLeave(true); return true;
}
function tdRules(open){
  var box = $('tdRules'); if (!box) return;
  if (!open) { box.classList.remove('show'); _td.rulesOpen = false; return; }
  var c = _td.cfg || {}, fee = Number(c.feePct) || 0;
  box.innerHTML = '<div class="td-rules-card"><h3>How Tap Duel works</h3><ol>'
    + '<li>Pick a stake and how long the round lasts. The stake leaves your wallet as soon as you press Find opponent.</li>'
    + '<li>We pair you with a real player who picked the same stake and the same length.</li>'
    + '<li>After the 3-2-1 countdown, tap the big circle as fast as you can until the clock stops.</li>'
    + '<li>The most taps wins both stakes' + (fee > 0 ? ', less ' + fee + '% of the loser\'s stake.' : '.') + '</li>'
    + '<li>Same number of taps is a draw: both stakes go back, with no fee.</li>'
    + '<li>No opponent within 30 seconds: your stake goes back to your wallet.</li>'
    + '<li>Taps faster than a person can tap are not counted, so auto-tappers do not help.</li></ol>'
    + '<button type="button" class="td-btn alt" onclick="tdRules(false)">Got it</button></div>';
  box.classList.add('show'); _td.rulesOpen = true;
}
window.tdRules = tdRules;
function tdRender(){
  var main = $('tdMain'); if (!main) return;
  var ph = _td.phase;
  document.getElementById('tdRoot').dataset.phase = ph;
  var wal = $('tdWal'); if (wal) wal.style.visibility = (ph === 'live' || ph === 'countdown') ? 'hidden' : '';
  if (ph === 'lobby') tdRenderLobby(main);
  else if (ph === 'searching') tdRenderSearching(main);
  else if (ph === 'countdown') tdRenderCountdown(main);
  else if (ph === 'live' || ph === 'settling') tdRenderBattle(main);
  else if (ph === 'done') tdRenderResult(main);
}

/* ---- lobby ---- */
function tdRenderLobby(main){
  var c = _td.cfg || {}, tiers = c.tiers || [], bal = Number((STATE.account || {}).walletBalance) || 0, t = tiers[_td.tier] || tiers[0] || { stake: 0, win: 0 };
  var online = Number(c.online) || 0, fee = Number(c.feePct) || 0;
  var stakes = tiers.map(function(x, i){
    var can = bal + 0.5 >= x.stake;
    return '<button type="button" class="td-stake' + (i === _td.tier ? ' on' : '') + (can ? '' : ' no') + '" onclick="tdPickTier(' + i + ')"><b>' + tdMoney(x.stake) + '</b><small>Win ' + tdMoney(x.win) + '</small>' + (can ? '' : '<i class="td-lk">' + TD_ICON.lock + '</i>') + '</button>';
  }).join('');
  var lens = (c.lengths || []).map(function(s){ return '<button type="button" class="td-len' + (s === _td.secs ? ' on' : '') + '" onclick="tdPickLen(' + s + ')">' + TD_ICON.clock + '<b>' + s + '</b><small>sec</small></button>'; }).join('');
  var hist = (c.history || []).slice(0, 6).map(function(h){
    var cls = h.result === 'win' ? 'w' : h.result === 'lose' ? 'l' : 'd', word = h.result === 'win' ? 'WIN' : h.result === 'lose' ? 'LOSS' : 'DRAW';
    var amt = h.result === 'draw' ? '0' : (h.net > 0 ? '+' : '-') + tdMoney(Math.abs(h.net));
    return '<div class="td-h ' + cls + '"><span class="td-hc">' + word + '</span><div><b>You ' + h.myTaps + ' : ' + h.oppTaps + ' ' + esc(h.tag || 'Player') + '</b><small>' + h.seconds + ' sec</small></div><em>' + amt + '</em></div>';
  }).join('');
  var can = bal + 0.5 >= t.stake;
  main.innerHTML = '<div class="td-scroll"><section class="td-hero"><div class="td-orbs"><i class="o1"></i><i class="o2"></i><span class="td-clash">' + TD_ICON.bolt + '</span></div>'
    + '<h3>Tap faster. Take the pot.</h3><p>Face a real player. Most taps wins the money.</p>'
    + '<div class="td-online"><i></i>' + (online > 0 ? '<b>' + online + '</b> ' + (online === 1 ? 'player in the arena' : 'players in the arena') : 'Be the first in the arena') + '</div></section>'
    + '<h4 class="td-h4">Choose your stake</h4><div class="td-stakes">' + stakes + '</div>'
    + '<h4 class="td-h4">Round length</h4><div class="td-lens">' + lens + '</div>'
    + '<div class="td-sum"><div><small>Your stake</small><b>' + cur() + ' ' + tdMoney(t.stake) + '</b></div><div><small>You win</small><b class="g">' + cur() + ' ' + tdMoney(t.win) + '</b></div><div><small>Fee</small><b>' + fee + '%</b></div></div>'
    + '<button type="button" class="td-cta" id="tdGo" onclick="tdJoin()">' + (can ? TD_ICON.bolt + '<span>Find opponent</span>' : '<span>Not enough balance - Add funds</span>') + '</button>'
    + '<h4 class="td-h4">Your recent duels</h4><div class="td-hist">' + (hist || '<div class="td-empty">No duels yet. Your first one is waiting.</div>') + '</div></div>';
}
window.tdPickTier = function(i){ _td.tier = i; tdRenderLobby($('tdMain')); };
window.tdPickLen = function(s){ _td.secs = s; tdRenderLobby($('tdMain')); };

/* ---- join / cancel ---- */
window.tdJoin = async function(){
  var c = _td.cfg; if (!c || _td.busy) return;
  var t = (c.tiers || [])[_td.tier]; if (!t) return;
  var bal = Number((STATE.account || {}).walletBalance) || 0;
  if (bal + 0.5 < t.stake) { tdLeave(false); setTimeout(function(){ try { openDepositSheet(); } catch (_) {} }, 400); return; }
  _td.busy = true; var go = $('tdGo'); if (go) go.disabled = true;
  var r = await post('/duel/join', { tier: t.tier, seconds: _td.secs, v: c.v });
  _td.busy = false; if (go) go.disabled = false;
  if (r.stale) return;
  if (r.status !== 'success') {
    if (r.code === 'STALE') { await loadDuelConfig(true); tdToast(r.message || 'Stakes were updated'); tdRender(); return; }
    if (r.code === 'ACTIVE' && r.seat) { _td.seat = r.seat; tdStartPoll(); return; }
    if (r.code === 'FUNDS') { tdToast(r.message || 'Not enough balance'); try { await refreshAccountQuiet(); } catch (_) {} tdRender(); return; }
    tdToast(r.message || 'Could not start the duel'); return;
  }
  _td.seat = r.seat; tdSetBal(r.walletBalance); tdApply(r, Date.now());
  tdStartPoll();
};
async function refreshAccountQuiet(){ var a = await api('/account', { quiet: true }); if (a && a.status === 'success' && a.account) { STATE.account = a.account; tdSetBal(); } }
window.tdCancel = async function(fromBack){
  if (!_td.seat || _td.phase !== 'searching') return;
  var b = $('tdCancelBtn'); if (b) b.disabled = true;
  var r = await post('/duel/cancel', { seat: _td.seat });
  if (r.status === 'success' || r.code === 'GONE') { tdStopPoll(); tdSetBal(r.walletBalance); _td.seat = null; _td.phase = 'lobby'; await loadDuelConfig(true); tdRender(); tdToast('Search cancelled. Your stake is back.'); if (fromBack === true && false) tdLeave(false); }
  else if (r.code === 'STARTED') { if (b) b.disabled = false; }
  else { if (b) b.disabled = false; tdToast(r.message || 'Could not cancel'); }
};

/* ---- the polling loop ---- */
function tdStopPoll(){ clearTimeout(_td.poll); _td.poll = null; _td.polling = false; tdCloseStream(); }
function tdStartPoll(){ tdStopPoll(); _td.polling = true; tdSyncOnce(); }
function tdEvery(){ var p = _td.phase; return p === 'live' ? (_td.useStamps && _td.stamps.length > _td.ack ? 1 : 200) : p === 'settling' ? 150 : p === 'countdown' ? 300 : p === 'searching' ? 700 : 450; }
/* ONE CLOCK: the server's time is read from every answer (Cristian's method: the server's clock was read about half a trip before the answer arrived) and the reading from the
   shortest trip of the last 15 seconds is kept. The round's start and end are absolute server times, so this phone and the opponent's show the same 3-2-1, GO and Time!
   to within a few tens of milliseconds, whatever either phone's own clock says. */
function tdClock(){ return _td.useStamps ? Date.now() + _td.off : Date.now(); }
function tdLearnClock(r, sent, got){
  if (!r || typeof r.serverNow !== 'number') return;
  var rtt = got - sent, s = _td.samples; s.push({ rtt: rtt, off: r.serverNow + rtt / 2 - got, at: got });
  while (s.length && got - s[0].at > 15000) s.shift();
  if (s.length > 20) s.shift();
  var best = s[0]; for (var i = 1; i < s.length; i++) if (s[i].rtt < best.rtt) best = s[i];
  _td.off = best.off; _td.offOk = true;
}
// Taps go to the server as soon as they are made (not on a timer): one request at a time, the next straight after the answer.
function tdKick(){ if (!_td.polling || !_td.seat || _td.inflight) return; if (Date.now() - _td.lastSend < 1) return; clearTimeout(_td.poll); tdSyncOnce(); }
// The other player's count and the end of the round arrive the moment they happen (one JSON line per change). A phone or a server without it just polls.
function tdOpenStream(){
  if (_td.stream || !_td.seat || _td.noStream || typeof AbortController === 'undefined') return;
  var ac = new AbortController(), seat = _td.seat; _td.stream = ac;
  (async function(){
    try {
      var tok = ''; try { if (window.fbAuth && window.fbAuth.currentUser) tok = await window.fbAuth.currentUser.getIdToken(); } catch (_) {}
      var resp = await fetch(API_BASE + '/duel/stream?seat=' + encodeURIComponent(seat), { headers: tok ? { Authorization: 'Bearer ' + tok } : {}, signal: ac.signal, cache: 'no-store' });
      if (!resp.ok || !resp.body || !resp.body.getReader || typeof TextDecoder === 'undefined') { if (resp.status === 404 || !resp.body) _td.noStream = true; return; }
      var rd = resp.body.getReader(), dec = new TextDecoder(), buf = '';
      for (;;) {
        var x = await rd.read(); if (x.done) break;
        buf += dec.decode(x.value, { stream: true }); var i;
        while ((i = buf.indexOf('\n')) >= 0) { var line = buf.slice(0, i); buf = buf.slice(i + 1); if (line) { try { tdPush(JSON.parse(line)); } catch (_) {} } }
      }
    } catch (_) {} finally { if (_td.stream === ac) _td.stream = null; }
  })();
}
function tdCloseStream(){ if (_td.stream) { try { _td.stream.abort(); } catch (_) {} _td.stream = null; } }
function tdPush(m){
  if (m.t === 'opp' && _td.view) { var n = Number(m.oppTaps) || 0; if (n >= (Number(_td.view.oppTaps) || 0)) _td.view.oppTaps = n; }
  else if (m.t === 'done') tdKick();
  if (m.t === 'opp' && typeof m.serverNow === 'number' && typeof m.myTaps === 'number') tdSnap(m.serverNow, m.myTaps, Number(m.oppTaps) || 0);
}
/* SAME NUMBERS ON BOTH PHONES AT THE SAME TIME: every count that arrives (a push line or a sync answer) carries the server's time. The numbers on screen are the server's counts of BOTH
   players as of a moment TD_SHOW_MS before the phone's reading of the server's clock now, so two phones show the same two numbers at the same instant (a count that arrives later than
   that is shown as soon as it arrives, as close as the network allows). The tap itself is felt at once (ripple, buzz, bump); the number follows with the server. */
var TD_SHOW_MS = 120;
function tdSnap(at, me, opp){
  var h = _td.hist, last = h.length ? h[h.length - 1] : null;
  if (last && at <= last.at) { if (at === last.at) { last.me = Math.max(last.me, me); last.opp = Math.max(last.opp, opp); } return; }
  h.push({ at: at, me: Math.max(me, last ? last.me : 0), opp: Math.max(opp, last ? last.opp : 0) }); if (h.length > 400) h.splice(0, h.length - 300);
}
function tdPickSnap(showAt){
  var h = _td.hist, r = { me: 0, opp: 0 };
  for (var i = h.length - 1; i >= 0; i--) if (h[i].at <= showAt) { r = h[i]; break; }
  return { me: r.me, opp: r.opp };
}
async function tdSyncOnce(){
  if (!_td.polling || !_td.seat || _td.inflight) return;
  _td.inflight = true;
  var sent = Date.now(), r, n = _td.stamps.length, body = { seat: _td.seat, taps: _td.taps };
  _td.lastSend = sent;
  if (_td.useStamps) { body.stamps = _td.stamps.slice(_td.ack, _td.ack + 240); body.from = _td.ack; body.total = n; body.fin = !!_td.over; }
  try { r = await post('/duel/sync', body); } catch (_) { r = null; }
  _td.inflight = false;
  if (!_td.polling) return;
  var got = Date.now();
  if (r && r.stale) return;
  if (!r || (r.status !== 'success' && r.code !== 'GONE')) { _td.poll = setTimeout(tdSyncOnce, 900); return; }
  if (r.code === 'GONE') { tdGone(); return; }
  if (typeof r.ack === 'number' && r.ack > _td.ack) _td.ack = Math.min(r.ack, n);
  var rtt = got - sent;
  if (rtt <= _td.bestRtt * 1.6 + 30) _td.bestRtt = Math.min(_td.bestRtt, rtt);
  tdLearnClock(r, sent, got);
  if (typeof r.serverNow === 'number' && typeof r.myTaps === 'number' && (r.phase === 'countdown' || r.phase === 'live' || r.phase === 'settling')) tdSnap(r.serverNow, r.myTaps, Number(r.oppTaps) || 0);
  // (a server without the shared clock: the time the answer was made is worked out from this answer's own trip, as before)
  _td.ref = got - Math.min(rtt, _td.bestRtt * 1.6 + 30) / 2;
  tdApply(r, got);
  if (_td.polling) { clearTimeout(_td.poll); _td.poll = setTimeout(tdSyncOnce, tdEvery()); }
}
// The server restarted, or the round is long gone: whatever was staked came back (or the result is in the history).
async function tdGone(){
  tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; await refreshAccountQuiet(); await loadDuelConfig(true); tdRender(); tdToast('That duel ended. Your balance is up to date.');
}
function tdApply(v, got){
  var prev = _td.phase;
  // a count that arrived on the live stream is never replaced by an older one from a slower answer
  var po = _td.view && _td.view.duelId && _td.view.duelId === v.duelId ? Number(_td.view.oppTaps) || 0 : 0; if (po > (Number(v.oppTaps) || 0)) v.oppTaps = po;
  _td.view = v;
  if (v.maxTps) _td.maxTps = v.maxTps;
  var ph = v.phase;
  if (ph === 'searching') { _td.phase = 'searching'; if (prev !== 'searching') tdRender(); tdPaintSearch(v); return; }
  if (ph === 'cancelled') {
    tdStopPoll(); _td.seat = null; _td.phase = 'lobby'; tdSetBal(v.walletBalance); tdRender();
    refreshAccountQuiet().then(function(){ return loadDuelConfig(true); }).then(function(){ if (_td.phase === 'lobby') tdRender(); });
    tdToast(v.reason === 'nobody' ? 'No opponent found. Your stake is back in your wallet.' : 'Search cancelled. Your stake is back.'); return;
  }
  if (ph === 'gone') { tdGone(); return; }
  if (ph === 'countdown' || ph === 'live' || ph === 'settling') {
    var ref = _td.ref || got, cur0 = _td.phase;
    if (typeof v.startAt === 'number' && typeof v.endAt === 'number' && _td.offOk) { _td.useStamps = true; _td.goAt = v.startAt; _td.endAt = v.endAt; }   // ONE clock: absolute server times
    else {
      _td.useStamps = false;
      if (ph === 'countdown') { _td.goAt = ref + v.startIn; _td.endAt = ref + v.left; }
      else if (ph === 'live') { _td.endAt = ref + v.left; _td.goAt = _td.endAt - v.seconds * 1000; }
    }
    tdOpenStream();
    if (ph === 'countdown') {
      if (cur0 !== 'countdown' && cur0 !== 'live' && cur0 !== 'settling') { _td.taps = 0; _td.stamps = []; _td.ack = 0; _td.over = false; _td.hist = []; _td.shown = [0, 0]; _td.phase = 'countdown'; tdRender(); }
    } else if (ph === 'live') {
      if (cur0 !== 'live' && cur0 !== 'settling') {
        if (cur0 !== 'countdown') { _td.taps = Math.max(_td.taps, v.myTaps || 0); _td.shown = [_td.taps, 0]; _td.over = false; _td.hist = []; _td.stamps = []; _td.ack = Number(v.ack) || 0; for (var q = 0; q < _td.ack; q++) _td.stamps.push(0); }   // opened mid-round (the app was closed): carry on from the server's count
        _td.phase = 'live'; tdRender();
      }
    } else if (cur0 !== 'live' && cur0 !== 'settling') { _td.phase = 'settling'; tdRender(); }
    else _td.phase = 'settling';
    if (_td.phase === 'countdown') tdPaintCount(); else tdPaintBattle(v);
    if (!_td.raf) _td.raf = requestAnimationFrame(tdFrame);
    return;
  }
  if (ph === 'done') {
    _td.phase = 'done'; tdStopPoll(); cancelAnimationFrame(_td.raf); _td.raf = 0; _td.result = v; tdSetBal(v.walletBalance); tdRender(); return;
  }
}

/* ---- searching ---- */
function tdRenderSearching(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-find"><div class="td-radar"><i></i><i></i><i></i><span class="td-me">' + TD_ICON.person + '</span></div>'
    + '<h3>Finding an opponent</h3><p id="tdFindSub">Waiting for a player with the same stake.</p>'
    + '<div class="td-chips"><span><small>Stake</small><b>' + cur() + ' ' + tdMoney(v.stake) + '</b></span><span><small>Round</small><b>' + (v.seconds || _td.secs) + ' sec</b></span></div>'
    + '<div class="td-bar"><i id="tdFindBar"></i></div><div class="td-find-t"><span id="tdFindT">30</span> s left to find a match</div>'
    + '<div class="td-online"><i></i><b id="tdFindOn">0</b> <span id="tdFindOnW">players in the arena</span></div>'
    + '<button type="button" class="td-btn alt" id="tdCancelBtn" onclick="tdCancel()">Cancel and take my stake back</button></div>';
}
function tdPaintSearch(v){
  var t = $('tdFindT'); if (!t) return;
  t.textContent = Math.ceil((v.searchLeft || 0) / 1000);
  var b = $('tdFindBar'); if (b) b.style.width = Math.max(0, Math.min(100, 100 * (v.searchLeft || 0) / (v.searchTotal || 30000))) + '%';
  var sub = $('tdFindSub'); if (sub) sub.textContent = (v.others > 0 && !(v.same > 0)) ? 'Players are waiting, but for a different stake or round length. Pick the same stake and the same seconds as them to be matched.' : 'Waiting for a player with the same stake.';
  var o = $('tdFindOn'); if (o) o.textContent = String(v.online || 1); var ow = $('tdFindOnW'); if (ow) ow.textContent = (v.online || 1) === 1 ? 'player in the arena' : 'players in the arena';
}

/* ---- match found + 3-2-1 ---- */
function tdRenderCountdown(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-cd"><div class="td-vsrow"><div class="td-who me">' + tdAvatar('you', 'me') + '<b>You</b></div><div class="td-vs">VS</div><div class="td-who opp">' + tdAvatar((v.opp || {}).tag, 'opp') + '<b>' + esc((v.opp || {}).tag || 'Player') + '</b></div></div>'
    + '<div class="td-pot2"><small>Winner takes</small><b>' + cur() + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-bigcount" id="tdBigCount"><span id="tdBigN">Match found</span></div><p class="td-cdhint">Get ready to tap the circle as fast as you can.</p></div>';
  _td.lastCount = -1;
}
function tdPaintCount(){
  var n = $('tdBigN'); if (!n) return;
  var left = _td.goAt - tdClock(), k = left > 3000 ? 4 : Math.max(0, Math.ceil(left / 1000));
  if (k === _td.lastCount) return; _td.lastCount = k;
  n.textContent = k >= 4 ? 'Match found' : k > 0 ? String(k) : 'GO!';
  n.className = k >= 4 ? 'small' : k > 0 ? 'n' : 'go'; var bc = $('tdBigCount'); if (bc) { bc.classList.remove('pop'); void bc.offsetWidth; bc.classList.add('pop'); }
  try { if (navigator.vibrate) navigator.vibrate(k === 0 ? 40 : 12); } catch (e) {}
}

/* ---- the battle ---- */
function tdRenderBattle(main){
  var v = _td.view || {};
  main.innerHTML = '<div class="td-arena"><div class="td-vsbar"><div class="td-side me">' + tdAvatar('you', 'me') + '<div><small>You</small><b id="tdMyN">0</b></div></div>'
    + '<div class="td-clock"><svg viewBox="0 0 64 64" aria-hidden="true"><circle class="bg" cx="32" cy="32" r="28"/><circle class="fg" id="tdClockArc" cx="32" cy="32" r="28" pathLength="100"/></svg><b id="tdSecs">' + (v.seconds || _td.secs) + '</b></div>'
    + '<div class="td-side opp"><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b id="tdOpN">0</b></div>' + tdAvatar((v.opp || {}).tag, 'opp') + '</div></div>'
    + '<div class="td-tug"><i class="me" id="tdTugMe"></i><i class="opp" id="tdTugOpp"></i><u id="tdKnob">' + TD_ICON.bolt + '</u></div>'
    + '<div class="td-pot3"><small>Winner takes</small><b>' + cur() + ' ' + tdMoney(v.win) + '</b></div>'
    + '<div class="td-padwrap" id="tdPadWrap"><svg class="td-padring" viewBox="0 0 200 200" aria-hidden="true"><circle class="bg" cx="100" cy="100" r="94"/><circle class="fg" id="tdPadArc" cx="100" cy="100" r="94" pathLength="100"/></svg>'
    + '<button type="button" class="td-pad" id="tdPad" aria-label="Tap"><span class="td-gloss"></span><span class="td-padbolt">' + TD_ICON.bolt + '</span><b>TAP!</b></button></div>'
    + '<p class="td-hint" id="tdHint">Tap the circle as fast as you can</p>'
    + '<div class="td-time" id="tdTimeUp"><span>Time!</span><small>Counting the taps...</small></div></div>';
  var pad = $('tdPad');
  if (_td.phase === 'settling') { var tu0 = $('tdTimeUp'); if (tu0) tu0.classList.add('show'); if (pad) pad.disabled = true; }
  if (pad) { pad.addEventListener('pointerdown', tdTap, { passive: false }); pad.addEventListener('contextmenu', function(e){ e.preventDefault(); }); pad.addEventListener('dragstart', function(e){ e.preventDefault(); }); }
}
function tdPaintBattle(v){
  if (!_td.view) return;
  var pad = $('tdPad'); if (!pad) return;
  if (_td.phase === 'settling') { var tu = $('tdTimeUp'); if (tu) tu.classList.add('show'); pad.disabled = true; }
}
// Each animation frame: the clock, the ring, the numbers and the tug-of-war follow the latest numbers smoothly.
function tdFrame(){
  _td.raf = 0;
  if (!_td.open) return;
  var now = tdClock(), ph = _td.phase;
  if (ph === 'countdown') {
    tdPaintCount();
    if (now >= _td.goAt) { _td.phase = 'live'; tdRender(); }
    _td.raf = requestAnimationFrame(tdFrame); return;
  }
  if (ph !== 'live' && ph !== 'settling') return;
  var v = _td.view || {}, total = (v.seconds || _td.secs) * 1000, left = Math.max(0, _td.endAt - now);
  if (ph === 'live' && now >= _td.endAt) { _td.phase = 'settling'; ph = 'settling'; _td.over = true; tdKick(); var pad = $('tdPad'); if (pad) pad.disabled = true; var tu = $('tdTimeUp'); if (tu) tu.classList.add('show'); var hint = $('tdHint'); if (hint) hint.style.visibility = 'hidden'; }
  var secs = $('tdSecs'); if (secs) { var s = Math.ceil(left / 1000); if (secs.textContent !== String(s)) { secs.textContent = String(s); } secs.parentNode.classList.toggle('hot', left <= 3000 && left > 0); }
  var frac = total ? left / total : 0, a = $('tdClockArc'), pa = $('tdPadArc');
  if (a) a.style.strokeDashoffset = String(100 - frac * 100); if (pa) pa.style.strokeDashoffset = String(100 - frac * 100);
  var pw = $('tdPadWrap'); if (pw) pw.classList.toggle('hot', left <= 3000 && left > 0);
  // the numbers: the server's counts of both players as of the same server instant (see tdSnap); without the shared clock (an older server) the old behaviour
  var mine, opp;
  if (_td.useStamps && _td.hist.length) { var sn = tdPickSnap(now - TD_SHOW_MS); mine = sn.me; opp = sn.opp; _td.shown[0] = mine; _td.shown[1] = opp; }
  else { mine = _td.taps; opp = Number(v.oppTaps) || 0; _td.shown[0] += (mine - _td.shown[0]) * 0.6; _td.shown[1] += (opp - _td.shown[1]) * 0.5; if (Math.abs(_td.shown[0] - mine) < 0.5) _td.shown[0] = mine; if (Math.abs(_td.shown[1] - opp) < 0.5) _td.shown[1] = opp; }
  var m = $('tdMyN'), o = $('tdOpN'); if (m && m.textContent !== String(Math.round(_td.shown[0]))) m.textContent = String(Math.round(_td.shown[0])); if (o) o.textContent = String(Math.round(_td.shown[1]));
  var sum = _td.shown[0] + _td.shown[1], share = sum > 0 ? _td.shown[0] / sum : 0.5;
  var tm = $('tdTugMe'), to = $('tdTugOpp'), kn = $('tdKnob'); if (tm) tm.style.width = (share * 100) + '%'; if (to) to.style.width = ((1 - share) * 100) + '%'; if (kn) kn.style.left = (share * 100) + '%';
  _td.raf = requestAnimationFrame(tdFrame);
}
function tdTap(ev){
  ev.preventDefault();
  if (_td.phase !== 'live') return;
  var now = tdClock(); if (now < _td.goAt || now > _td.endAt) return;
  var cap = Math.floor((now - _td.goAt - 120) / 1000 * (_td.maxTps || 12)) + 3;
  var pad = $('tdPad'), wrap = $('tdPadWrap');
  if (_td.taps >= cap) { if (pad) { pad.classList.add('slow'); setTimeout(function(){ pad.classList.remove('slow'); }, 120); } return; }
  _td.taps++;
  if (_td.useStamps) { _td.stamps.push(Math.round(now)); tdKick(); }
  try { if (navigator.vibrate) navigator.vibrate(5); } catch (e) {}
  if (pad) { pad.classList.add('hit'); clearTimeout(pad._t); pad._t = setTimeout(function(){ pad.classList.remove('hit'); }, 60); }
  if (wrap) {
    var r = pad.getBoundingClientRect(), i = document.createElement('i'); i.className = 'td-rip';
    i.style.left = (ev.clientX - r.left) + 'px'; i.style.top = (ev.clientY - r.top) + 'px'; pad.appendChild(i);
    if (pad.querySelectorAll('.td-rip').length > 10) pad.removeChild(pad.querySelector('.td-rip'));
    setTimeout(function(){ if (i.parentNode) i.parentNode.removeChild(i); }, 520);
  }
  var m = $('tdMyN'); if (m) { m.classList.remove('bump'); void m.offsetWidth; m.classList.add('bump'); }
}

/* ---- the result ---- */
function tdRenderResult(main){
  var v = _td.result || {}, res = v.result, w = res === 'win', d = res === 'draw';
  var title = w ? 'You won!' : d ? 'It\'s a draw' : 'You lost', amt = w ? '+' + tdMoney(v.net) : d ? '0' : '-' + tdMoney(Math.abs(v.net));
  var sub = w ? 'Your winnings are in your wallet.' : d ? 'Same number of taps. Your stake went back to your wallet.' : 'So close. Take your revenge.';
  var conf = ''; if (w) for (var i = 0; i < 34; i++) conf += '<i style="--x:' + Math.round(Math.random() * 100) + '%;--r:' + Math.round(Math.random() * 720 - 360) + 'deg;--d:' + (Math.random() * .7).toFixed(2) + 's;--t:' + (2.2 + Math.random() * 1.6).toFixed(2) + 's;--c:' + ['#ffb000', '#2de2ff', '#ff4d8d', '#52f0a5', '#fff'][i % 5] + '"></i>';
  var bal = Number((STATE.account || {}).walletBalance) || 0, t = ((_td.cfg || {}).tiers || [])[_td.tier], can = t ? bal + 0.5 >= t.stake : false;
  var tot = (v.myTaps || 0) + (v.oppTaps || 0), pm = tot ? Math.round(100 * v.myTaps / tot) : 50;
  main.innerHTML = '<div class="td-res ' + (w ? 'w' : d ? 'd' : 'l') + '"><div class="td-conf">' + conf + '</div>'
    + '<div class="td-medal">' + (w ? TD_ICON.trophy : d ? TD_ICON.flag : TD_ICON.bolt) + '</div><h2>' + title + '</h2><p>' + sub + '</p>'
    + '<div class="td-amt ' + (w ? 'g' : d ? '' : 'r') + '"><small>' + cur() + '</small><b id="tdAmt">' + amt + '</b></div>'
    + '<div class="td-score"><div><small>You</small><b>' + (v.myTaps || 0) + '</b></div><div class="td-sbar"><i style="width:' + pm + '%"></i></div><div><small>' + esc((v.opp || {}).tag || 'Player') + '</small><b>' + (v.oppTaps || 0) + '</b></div></div>'
    + '<div class="td-newbal"><small>Wallet balance</small><b>' + cur() + ' ' + tdMoney(bal) + '</b></div>'
    + '<button type="button" class="td-cta" onclick="tdAgain()">' + TD_ICON.bolt + '<span>' + (can ? 'Play again' : 'Back to lobby') + '</span></button>'
    + '<button type="button" class="td-btn alt" onclick="tdLobby()">Back to lobby</button></div>';
  try { if (navigator.vibrate) navigator.vibrate(w ? [30, 40, 30, 40, 60] : 30); } catch (e) {}
  if (w) tdCountUp($('tdAmt'), Number(v.net) || 0, '+');
}
function tdCountUp(el, to, sign){
  if (!el || !to) return; var t0 = Date.now(), dur = 900;
  (function step(){ var k = Math.min(1, (Date.now() - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = sign + tdMoney(Math.round(to * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); })();
}
window.tdLobby = async function(){ _td.seat = null; _td.phase = 'lobby'; _td.taps = 0; await loadDuelConfig(true); tdRender(); };
window.tdAgain = async function(){
  var t = ((_td.cfg || {}).tiers || [])[_td.tier], bal = Number((STATE.account || {}).walletBalance) || 0;
  await tdLobby(); if (t && bal + 0.5 >= t.stake) tdJoin();
};

/* ====================== MORE WAYS TO PAY: "Manual Pay" (MTN, Airtel, USDT TRC20, USDT BEP20) ======================
   The Deposit page has the gateway method and ONE extra method, "Manual Pay" (the owner can rename both). Pay with Manual Pay opens the same two pages Smart AI has:
   page 1 picks MTN / Airtel / a USDT network and the number you pay from; page 2 gives the owner's number or wallet, the clock, Refresh, and the SMS / transaction hash box.
   Nothing here credits a wallet: the owner approves the claim in Deposits and Refresh then turns to Paid. */
var PGP_IMG = {
  mtn: 'data:image/webp;base64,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',
  airtel: 'data:image/webp;base64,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',
  trc20: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAYAAABccqhmAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAAAAAAAAPlDu38AAAAHdElNRQfqCx4ONgbW/JqzAABndElEQVR42u2dd3wc1dW/n3NndlddsmzJvfcCxmAwvbfQQ0hIhRBI3vTkl95IAqSS5E3ykpBKQnpCIIXeAoQONgbbGPcuS5Zt9bLaMvf8/piZ1crYYBvZWtvzfBCWtt65M/fOueee8z0QEREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREbFfkYFuwKGAqgrgkM2yfvUK3nLHj+2XL3//UOtx2fr27e6y9m1sT3WyNdlOfU8nW700aS9r3z7hyHcOL6k8RlVznyUiLG/dcte9dcsejhnHGeYkmFRaSVVxObWJMqZVDWVCZY2pKi1/8exvfuixDf/v56Z27DgwRgErIrq3xxFx8BFNAPuIJc31k17etqnm/tWLvPp0V+W84eM/Vt/dUVHX1qTbu9u109jyqqKyI3u8jOnIpEl5WTI2i1FQFAWs+v/uiACOCAooYIwhZlzixlDuJih243h4m5PJ7pXjy4bI6IpqM7SsasP9a176xdGDR2fPHH+YTBsyfNPUyqGbB7qfIgaWaAJ4g2gq6S5qbqi6ZdlTHDNqymXzt6yf+Wjd8uyIqtqzrOq05s5Wuz3VRRIbswqqSpEYFMVTRQTC0yDhj7z2aQnv4SpgUWyuMf4TuYlBBC94zBGjJZhsRaKU4RWDTCqbfqY72bngxDHTmhdvr/vNMSW1qatmnWgnDh7RKo6xRBwSRBPAHhCY8oiI3r5h8dznNq+a9kTj+mGTKwZ/YFXr1lh3Nl3bms2U9GTTqFpUIS4G5NWDWtn7zg+tAsn/g7wHVUGk75eIoKp41uKpYoxgxOC6sQzZbMOEsmqdUF3TXNe8/ednjZ2ZnFY76tmLR89clX/MA93/Ef1PNAHsBprNypP1qyY+smXViFK3+CMPb1xWsTnbPT1r7dimZDuetTjG4CAE/yH+uEEluGMPdE+rotJraQBo3lSSVYuqUuzEqCouJ6a6dHLp4Lp5IyZsSGaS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',
  bep20: 'data:image/png;base64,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',
  head: 'data:image/webp;base64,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'
};

var MWP_KEY = 'personalcare_more_ways_order';
var _mwp = { ch: null, chAt: 0, method: 'C', group: 'gw' };
function mwpIsCoin(n){ return n === 'USDT TRC20' || n === 'USDT BEP20'; }
function mwpIsMobile(n){ return /^(mtn|airtel)$/i.test(String(n || '')); }
async function mwpChannels(fresh){
  if (!fresh && _mwp.ch && Date.now() - _mwp.chAt < 20000) return _mwp.ch;
  try { var r = await api('/public/pay-channels', { quiet: true }); if (r && r.status === 'success') { _mwp.ch = r; _mwp.chAt = Date.now(); } } catch (_) {}
  return _mwp.ch;
}
function mwpHasMethods(ch){ return !!ch && (((ch.manual || []).length > 0) || (Number(ch.rate) > 0 && (ch.crypto || []).length > 0)); }
function mwpGatewayName(){ var n = String((STATE.settings || {}).payNameC || '').trim(); return n || (brandName() + ' Pay -C'); }
function mwpManualName(){ var n = String((STATE.settings || {}).payNameManual || '').trim(); return n || 'Manual Pay'; }
// The deposit page: the gateway method, and Manual Pay beside it once the owner has added at least one number or wallet.
async function mwpPaintMethods(){
  var seq = window._sheetSeq, ch = await mwpChannels(), box = $('depPays');
  if (!box || seq !== window._sheetSeq || !ch) return;
  box.querySelectorAll('button[data-g]').forEach(function(b){ b.remove(); });
  if (ch.foreign) { _mwp.group = 'manual'; _mwp.method = 'MANUAL'; }
  if (mwpHasMethods(ch)) {
    var mb = document.createElement('button'); mb.type = 'button'; mb.dataset.g = 'manual'; mb.dataset.m = 'MANUAL';
    mb.onclick = function(){ pickPayLabel(this); }; mb.innerHTML = '<span>' + esc(mwpManualName()) + '</span>'; box.appendChild(mb);
  } else if (!ch.foreign) _mwp.group = 'gw';
  mwpMark(); mwpApply(); mwpResumeBar();
}
function mwpMark(){
  var box = $('depPays'), man = _mwp.group === 'manual';
  if (box) box.querySelectorAll('button').forEach(function(b){ b.classList.toggle('on', man ? b.dataset.g === 'manual' : b.dataset.m === 'C'); });
}
// Manual Pay keeps the Deposit page bare (the amount, the two methods, Pay): the number you pay from is asked on the next page.
function mwpApply(){
  var man = _mwp.group === 'manual';
  var card = document.querySelector('.ck-numcard'); if (card) card.style.display = man ? 'none' : '';
}
function mwpResumeBar(){
  var old = $('mwpResume'); if (old) old.remove();
  var st = null; try { st = JSON.parse(localStorage.getItem(MWP_KEY) || 'null'); } catch (_) {}
  if (!st || !STATE || st.uid !== mwpWho()) return;
  if (Date.now() - st.at > 3600000 + 120000) { try { localStorage.removeItem(MWP_KEY); } catch (_) {} return; }
  var box = $('depPays'); if (!box) return;
  var bar = document.createElement('div'); bar.id = 'mwpResume'; bar.className = 'mwp-resume';
  bar.innerHTML = '<span>You have an unfinished payment.</span><button type="button" onclick="mwpResume()">Continue</button>';
  box.parentNode.insertBefore(bar, box);
}
window.mwpResume = async function(){
  var st = null; try { st = JSON.parse(localStorage.getItem(MWP_KEY) || 'null'); } catch (_) {}
  if (!st) return;
  gpEnsure(); gpLoading(true);
  var r; try { r = await post('/deposit/manual/order', { amount: st.amount, network: st.network, depositId: st.depositId, resume: true }); } catch (_) { r = null; } finally { gpLoading(false); }
  if (r && r.status === 'success') { gpOpenPay(r, false); return; }
  gpClearResume();
  var bar = $('mwpResume'); if (bar) bar.remove();
  notify('This payment is no longer open. Start a new one.');
};
function mwpWho(){ return String((STATE.account || {}).phone || ''); }

/* ---- the two pages (the same look, colours and loader as Smart AI) ---- */
var _gp = { amount: 0, network: '', order: null, skew: 0, expMs: 0, timer: null, poll: null, busy: false, submitted: false, finished: false, coin: false, rate: 0, revealed: false, skelT: null };
var _gpActive = false, _gpOpen = false, _gpIgnorePop = false, _gpEntering = false, _gpToastT = null, _gpLoadN = 0, _gpDigits = '';
var GP_ORDER_MS = 60 * 60 * 1000;
var GP_ICONS = {
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="10.4" y="4.6" width="3.2" height="10.2" rx="1.6"/><circle cx="12" cy="18.7" r="1.9"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  // The Submit arrow: a darker disc with a light chevron (the owner's screenshot: disc 55 px, chevron 3.8 px, on a 229,134,8 button).
  chev: '<svg viewBox="0 0 55 55" aria-hidden="true"><circle cx="27.5" cy="27.5" r="27.5" fill="rgba(0,0,0,.157)"/><path d="M21.75 14.5L34.35 27.1L21.75 39.5" fill="none" stroke="#efb468" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  // The four step pictures, drawn on a 90 x 90 grid = the 90 px disc of the owner's screenshots (all #6f849f on #ebecf0).
  card: '<svg viewBox="0 0 90 90" aria-hidden="true"><g fill="#6f849f"><rect x="24.4" y="25.6" width="41.6" height="10" rx="2"/><rect x="24.4" y="38.6" width="41.6" height="25" rx="2.5"/></g><rect x="49.4" y="54.4" width="12.2" height="3" rx="1.5" fill="#ebecf0"/></svg>',
  refresh: '<svg viewBox="0 0 90 90" aria-hidden="true"><circle cx="45" cy="44.6" r="26" fill="#6f849f"/><path d="M53.2 34.8A12.8 12.8 0 1 0 53.2 54.4" fill="none" stroke="#ebecf0" stroke-width="3" stroke-linecap="round"/><path d="M47 40.5H58.5V30" fill="none" stroke="#ebecf0" stroke-width="3" stroke-linejoin="miter"/></svg>',
  person: '<svg viewBox="0 0 90 90" aria-hidden="true"><rect x="19" y="24" width="42" height="35.4" rx="3.5" fill="#6f849f"/><rect x="27" y="33" width="11" height="3.6" rx="1.8" fill="#ebecf0"/><rect x="27" y="42.6" width="11" height="4" rx="2" fill="#ebecf0"/><g fill="#6f849f" stroke="#ebecf0" stroke-width="2.4" paint-order="stroke"><circle cx="56" cy="38" r="8.8"/><path d="M38 59.4C38 51.5 46 49 56 49S74 51.5 74 59.4Z"/></g></svg>',
  bulb: '<svg viewBox="0 0 90 90" aria-hidden="true"><g fill="#6f849f"><circle cx="45" cy="44" r="17"/><rect x="37" y="63" width="16" height="3.4" rx="1.7"/><rect x="41" y="69" width="8" height="3.6" rx="1.8"/><rect x="42.3" y="17.4" width="5.4" height="7.2" rx="2.7"/><rect x="16.9" y="39.4" width="9" height="4.4" rx="2.2"/><rect x="64.1" y="39.4" width="9" height="4.4" rx="2.2"/><rect x="22.5" y="25.4" width="9" height="4.4" rx="2.2" transform="rotate(42 27 27.6)"/><rect x="58.1" y="25.4" width="9" height="4.4" rx="2.2" transform="rotate(-42 62.6 27.6)"/></g></svg>',
  // The copy picture: a square with a plus in front of a second one (the owner's screenshot, 80 px grid, #70675e, 4.6 px line).
  copy: '<svg viewBox="0 0 80 80" fill="none" stroke="#70675e" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M56.9 18.8V17Q56.9 11.9 51.8 11.9H18.2Q13.1 11.9 13.1 17V50Q13.1 55 18.2 55H19.4"/><rect x="25.1" y="23.1" width="40" height="40" rx="7"/><path d="M36.5 43.1H54.1M45 34.9V52.3"/></svg>',
  swoosh: '<svg viewBox="0 0 24 24" fill="none" stroke="#f7ead2" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17L17 7M9.5 7H17v7.5"/></svg>'
};
function gpHeadArt(){
  // The header's flowing lines are the picture /icons/gp-head.webp (cut from the owner's screenshot); only the small pictures are filled in here.
  document.querySelectorAll('.gp-ov [data-gp]').forEach(function(n){ if (!n.firstChild && GP_ICONS[n.dataset.gp]) n.innerHTML = GP_ICONS[n.dataset.gp]; });
}
function gpNow(){ return Date.now() + (_gp.skew || 0); }
var GP_DOM = `  <div class="gp-ov" id="pcGpPick">
    <div class="gp-wrap"><div class="gp-card1">
      <img class="gp-logo1" id="gpLogo1" alt="">
      <p class="gp-t">Please fill in your payment method and the actual payment account you will use to make the payment.</p>
      <div class="gp-amt-line">Payment Amount: <b><small id="gpCur1">UGX</small><span id="gpAmt1">0</span></b></div>
      <div class="gp-sel-t">Please select a payment method</div>
      <div class="gp-methods">
        <span id="gpManual" style="display:contents"></span>
      </div>
      <div class="gp-cnote" id="gpCNote" style="display:none"></div>
      <div class="gp-numbox" id="gpNumBox" style="display:none"><b id="gpDial">+256</b><input id="gpPhone" type="tel" inputmode="numeric" maxlength="13" autocomplete="off" placeholder="Please enter your actual payment account"></div>
      <div class="gp-warn" id="gpWarn" style="display:none"><i><svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="10.4" y="4.6" width="3.2" height="10.2" rx="1.6"/><circle cx="12" cy="18.7" r="1.9"/></svg></i><span>Please fill in your payment account accurately,<br> incorrect filling may result in the loss of the transferred funds.</span></div>
      <button type="button" class="gp-btn" id="gpConfirm" onclick="gpConfirm()"><span>Confirm</span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></button>
    </div></div>
  </div>

  <div class="gp-ov" id="pcGpPay">
    <div class="gp-head">
      <img class="gp-logo2" id="gpLogo2" alt="">
      <div class="gp-ribbon">Transaction expires later</div>
      <div class="gp-timer" id="gpTimer"><i>0</i><i>0</i><em>:</em><i>1</i><i>5</i><em>:</em><i>0</i><i>0</i></div>
    </div>
    <div class="gp-card2">
      <section class="gp-step"><span class="gp-ic" data-gp="card"></span>
        <h4 class="gp-h">COPY &amp; PAY</h4>
        <p class="gp-sub gp-skel-hide" id="gpCopySub">Copy this <b>USDT TRC20</b> address and make payment</p>
        <div class="gp-box">
          <p class="gp-lab">Total Amount:</p>
          <div class="gp-money"><span id="gpCur2">UGX</span><b id="gpAmt2">0</b></div>
          <div id="gpUsdtBox" style="display:none"><p class="gp-lab l1">Send exactly:</p><div class="gp-money"><b id="gpUsdt">0</b><span>USDT</span></div></div>
          <div class="gp-qr gp-skel-hide" id="gpQr" style="display:none"></div>
          <p class="gp-lab l1" id="gpAcctLab">USDT TRC20 Address:</p>
          <div class="gp-row"><span class="gp-big" id="gpAcct"></span><button type="button" class="gp-cp" onclick="gpCopyId('gpAcct')" aria-label="Copy the wallet address" data-gp="copy"></button></div>
          <p class="gp-lab l2 gp-skel-hide" id="gpNameLab" style="display:none">Account Name:</p>
          <div class="gp-row r2 gp-skel-hide" id="gpNameRow" style="display:none"><span class="gp-big nm" id="gpName"></span><button type="button" class="gp-cp" onclick="gpCopyId('gpName')" aria-label="Copy the account name" data-gp="copy"></button></div>
        </div>
      </section>
      <section class="gp-step"><span class="gp-ic" data-gp="refresh"></span>
        <h4 class="gp-h">Payment completed?</h4>
        <p class="gp-sub gp-skel-hide">Click <b>"Refresh"</b> to check if it is successful</p>
        <div class="gp-box">
          <div class="gp-paid"><span class="l">Amount paid:</span></div>
          <div class="gp-row gp-skel-hide" style="margin-top:5.1px"><div class="gp-paidv" id="gpPaid"><small id="gpCur3">UGX</small><b id="gpPaidN">0</b><span class="gp-tick" data-gp="check"></span></div><button type="button" class="gp-refresh" id="gpRefresh" onclick="gpRefresh()">Refresh</button></div>
          <hr class="gp-hr">
          <p class="gp-note gp-skel-hide">The payment is expected to be successful in 2-10 minutes.<br> Click to refresh the results.</p>
          <div id="gpFaster" style="display:none">
            <p class="gp-faster">Get results faster!</p>
            <p class="gp-fill" id="gpFillT">Paste the transaction hash (TXID) of your transfer</p>
            <textarea class="gp-ta" id="gpSms" maxlength="2000" autocomplete="off" spellcheck="false" placeholder="Transaction hash (TXID)"></textarea>
            <p class="gp-lose" id="gpLose"><i>*</i><span id="gpLoseT">A wrong hash, or a transfer on another network, will result in payment loss.</span></p>
            <button type="button" class="gp-btn" id="gpSubmit" onclick="gpSend()"><span>Submit</span><i data-gp="chev"></i></button>
            <p class="gp-sentmsg" id="gpSentMsg" style="display:none">Submitted. Our team is checking your payment. Tap Refresh to see the result.</p>
          </div>
        </div>
      </section>
      <section class="gp-step" id="gpMineSec" style="display:none"><span class="gp-ic" data-gp="person"></span>
        <h4 class="gp-h">Your payment account:</h4>
        <div class="gp-box gp-skel-hide" id="gpMineBox" style="cursor:pointer" onclick="gpCopy($('gpMine').textContent,'Copied.',true,this)"><p class="gp-acct" id="gpMine"></p></div>
      </section>
      <section class="gp-step gp-skel-hide"><span class="gp-ic" data-gp="bulb"></span>
        <h4 class="gp-h">Payment reminder</h4>
        <div class="gp-box"><p class="gp-how" id="gpHow"></p><ul class="gp-steps" id="gpSteps"></ul></div>
      </section>
  </div>
  </div>
`;
// The pages and their notices are built once, the first time they are needed.
function gpEnsure(){
  if ($('pcGpPick')) return;
  var wrap = document.createElement('div'); wrap.id = 'gpRoot'; wrap.innerHTML = GP_DOM
    + '<div class="gp-toast" id="gpToast" role="status"></div>'
    + '<div class="gp-loading" id="gpLoading" role="status"><i></i><span>Loading...</span></div>'
    + '<div class="gp-done" id="gpDone"><div class="c"><div class="pic" id="gpDonePic"></div><h3 id="gpDoneT"></h3><p id="gpDoneP"></p><button type="button" class="gp-btn" id="gpDoneBtn"><span>OK</span></button></div></div>'
    + '<div class="gp-exp" id="gpExpired" onclick="gpExpiredClose()"><div class="c"><div id="geArt"></div><p>The transaction has expired</p></div></div>';
  document.body.appendChild(wrap);
  var logo = ((document.querySelector('link[rel="icon"]') || {}).href) || '/icon-192.png';
  ['gpLogo1', 'gpLogo2'].forEach(function(id){ var el = $(id); if (el) el.src = logo; });
  var head = document.querySelector('#pcGpPay .gp-head'); if (head) head.style.backgroundImage = 'url(' + PGP_IMG.head + ')';
  $('gpDial').textContent = dialPlus();
  gpHeadArt();
}
/* ---- notices ---- */
function gpToast(msg, pill, anchor){
  var el = $('gpToast'); if (!el) return;
  el.textContent = msg; el.className = 'gp-toast' + (pill ? ' pill' : '');
  // "Copied." sits on the box that was tapped (centred across, at that box's height); every other notice is in the middle of the screen.
  if (pill && anchor && anchor.getBoundingClientRect) { var r = anchor.getBoundingClientRect(); el.style.top = Math.round(r.top + r.height / 2) + 'px'; } else el.style.top = '';
  void el.offsetWidth; el.classList.add('show');
  clearTimeout(_gpToastT); _gpToastT = setTimeout(function(){ el.classList.remove('show'); }, pill ? 1500 : 2300);
}
// The Loading box stays up for at least 0.8 s, however fast the server answers (in the recordings it is always seen for a moment).
var _gpLoadAt = 0, _gpLoadHide = null;
function gpLoading(on){
  _gpLoadN = Math.max(0, _gpLoadN + (on ? 1 : -1));
  var el = $('gpLoading'); if (!el) return;
  clearTimeout(_gpLoadHide);
  if (_gpLoadN > 0) { if (!el.classList.contains('show')) _gpLoadAt = Date.now(); el.classList.add('show'); return; }
  var wait = Math.max(0, 800 - (Date.now() - _gpLoadAt));
  _gpLoadHide = setTimeout(function(){ if (_gpLoadN === 0) el.classList.remove('show'); }, wait);
}
function gpCopyFallback(text){
  try {
    var t = document.createElement('textarea');
    t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;top:0;left:0;opacity:0;font-size:16px';
    document.body.appendChild(t); t.select(); t.setSelectionRange(0, t.value.length);
    var ok = document.execCommand('copy'); document.body.removeChild(t); return !!ok;
  } catch (e) { return false; }
}
// The clipboard API only exists on a secure address; the older way still works on the preview address, so both are tried.
function gpCopy(text, msg, pill, anchor){
  text = String(text || ''); if (!text) return;
  var ok = function(){ gpToast(msg || 'Copied.', pill, anchor); };
  var bad = function(){ if (gpCopyFallback(text)) ok(); else gpToast('Could not copy'); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(ok, bad); else bad();
}
function gpCopyId(id){ var el = $(id); if (el) gpCopy(el.textContent, 'Successful replication'); }
/* ---- showing a page ---- */
function gpShow(id, over){
  var el = $(id); if (!el) return;
  var prev = over ? $('pcGpPick') : null;
  if (prev && prev !== el) setTimeout(function(){ if (prev !== el) prev.classList.remove('show'); }, 360);
  el.scrollTop = 0; el.classList.add('show');
  document.body.classList.add('gp-open');
  // The pages own one history entry: Back closes them and stays on the Deposit page.
  try { if (_gpOpen) history.replaceState({ gp: 1 }, ''); else history.pushState({ gp: 1 }, ''); } catch (e) {}
  _gpOpen = true; _gpActive = true;
}
// Hides the pages and stops the clock and the check (the order stays open on the server for a resume). fromPop: Back already took the history entry.
function gpLeave(fromPop){
  _gpActive = false; clearInterval(_gp.timer); clearInterval(_gp.poll); clearTimeout(_gp.skelT); _gp.timer = null; _gp.poll = null; _gp.busy = false;
  ['pcGpPick', 'pcGpPay', 'gpDone', 'gpExpired'].forEach(function(id){ var el = $(id); if (el) el.classList.remove('show'); });
  _gpLoadN = 0; clearTimeout(_gpLoadHide); var l = $('gpLoading'); if (l) l.classList.remove('show');
  document.body.classList.remove('gp-open');
  var was = _gpOpen; _gpOpen = false;
  if (was && !fromPop) { try { if (history.state && history.state.gp) { _gpIgnorePop = true; setTimeout(function(){ _gpIgnorePop = false; }, 700); history.back(); } } catch (e) {} }
}
// The phone's Back button: called first by the popstate handler.
function gpPop(){
  if (_gpIgnorePop) { _gpIgnorePop = false; return true; }
  if (_gpOpen) { gpLeave(true); return true; }
  return false;
}
// Paid (or the OK after a payment): back to the app, the Deposit page closed, the account asked again.
function gpFinish(){
  var wasOpen = _gpOpen;
  gpLeave(true);
  try { closeSheet({ keepHistory: true }); } catch (e) {}
  if (wasOpen) { try { _gpIgnorePop = true; setTimeout(function(){ _gpIgnorePop = false; }, 700); history.go(-2); } catch (e) { _gpIgnorePop = false; } }
  try { refreshAfterWithdraw(); } catch (e) {}
}
/* ---- Pay on the Deposit page -> page 1 ---- */
async function gpStart(){
  var submitBtn = $('depSubmitBtn'); if (!submitBtn || submitBtn.disabled || _gpEntering) return;
  var amount = parseMoneyInput(($('depAmount') || {}).value);
  if (!amount || amount <= 0) return notify('Please enter the Deposit amount');
  var s = STATE.settings || {};
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX(s.minDeposit));
  gpEnsure(); _gpEntering = true; gpLoading(true);
  var seq = window._sheetSeq, r;
  try { r = await mwpChannels(true); } catch (_) { r = null; }
  gpLoading(false); _gpEntering = false;
  if (seq !== window._sheetSeq) return;
  if (!r || r.status !== 'success' || !mwpHasMethods(r)) return notify('This payment method is not available right now.');
  gpOpenPick(amount, r);
}
function gpOpenPick(amt, r){
  gpEnsure();
  _gp.amount = amt; _gp.network = ''; _gp.busy = false; _gp.rate = Number(r.rate) || 0;
  $('gpAmt1').textContent = numGroup(amt, false); $('gpCur1').textContent = cur(); $('gpPhone').value = '';
  $('gpConfirm').disabled = false; $('pcGpPick').classList.remove('busy');
  var cards = [];
  ((r && r.manual) || []).forEach(function(m){ var nm = String(m.name || ''); if (nm) cards.push({ net: nm, label: nm, coin: false }); });
  if (_gp.rate > 0) ((r && r.crypto) || []).forEach(function(c){ cards.push({ net: String(c.network), label: String(c.label || c.network), coin: true }); });
  var box = $('gpManual');
  box.innerHTML = cards.map(function(c){
    var low = c.net.toLowerCase(), logo = c.coin ? (c.net === 'USDT BEP20' ? PGP_IMG.bep20 : PGP_IMG.trc20) : low === 'mtn' ? PGP_IMG.mtn : low === 'airtel' ? PGP_IMG.airtel : '';
    var named = !c.coin || c.label !== c.net;
    return '<button type="button" class="gp-m' + (named ? ' gp-man' : '') + '" data-name="' + esc(c.net) + '" onclick="gpPickNet(this.dataset.name)">' + (logo ? '<img src="' + logo + '" alt="">' : '<span class="gp-mi" aria-hidden="true">' + esc(c.label.charAt(0).toUpperCase()) + '</span>') + '<span class="gp-ml" data-no-i18n>' + esc(c.label) + '</span><i class="gp-tri">' + GP_ICONS.check + '</i></button>';
  }).join('');
  gpSetCryptoMode('');
  gpShow('pcGpPick');
}
// The note under the chosen method says how it is paid: a coin on its network, or a number the owner gave.
function gpSetCryptoMode(n){
  var c = !!n && mwpIsCoin(n), m = !!n && !c;
  $('gpNumBox').style.display = m ? '' : 'none'; $('gpWarn').style.display = m ? '' : 'none';
  var note = $('gpCNote'); note.style.display = c ? '' : 'none';
  if (c) note.textContent = 'You pay in USDT on the ' + (n === 'USDT TRC20' ? 'TRC20 (Tron)' : 'BEP20 (BNB Smart Chain)') + ' network. 1 USDT = ' + cur() + ' ' + numGroup(_gp.rate, false) + '. The next page gives the wallet address to pay to.';
  if (m) { var mob = mwpIsMobile(n); $('gpNumBox').querySelector('b').style.display = mob ? '' : 'none'; $('gpPhone').maxLength = mob ? 13 : 20; }
}
function gpPickNet(n){
  _gp.network = n;
  document.querySelectorAll('#pcGpPick .gp-m').forEach(function(e){ e.classList.toggle('on', e.dataset.name === n); });
  gpSetCryptoMode(n);
}
async function gpConfirm(){
  if (_gp.busy) return;
  if (!_gp.network) { gpToast('Please select a payment method first'); return; }
  var asked = { amount: _gp.amount, network: _gp.network };
  if (!mwpIsCoin(_gp.network)) {
    var raw = $('gpPhone').value.trim();
    if (!raw) { gpToast('Please enter payment account number'); return; }
    if (mwpIsMobile(_gp.network) ? !cleanPhone(raw) : false) { gpToast('The mobile phone number format is incorrect'); return; }
    if (raw.replace(/\D/g, '').length < 6) { gpToast('The mobile phone number format is incorrect'); return; }
    asked.phone = raw;
  }
  _gp.busy = true; $('gpConfirm').disabled = true; $('pcGpPick').classList.add('busy'); gpLoading(true);
  var r; try { r = await post('/deposit/manual/order', asked); } catch (_) { r = null; }
  _gp.busy = false;
  if (!_gpActive || !r || r.status !== 'success' || !r.depositId) {
    gpLoading(false); $('gpConfirm').disabled = false; $('pcGpPick').classList.remove('busy');
    if (_gpActive) gpToast((r && r.message) || 'Could not start the payment');
    return;
  }
  gpSave(r);
  gpOpenPay(r, true);   // page 2 fades in as an empty skeleton while the Loading box is still up, then the values fill in
}
/* ---- page 2 ---- */
function gpOpenPay(o, skeleton){
  gpEnsure();
  _gp.order = o; _gp.amount = Number(o.amount) || 0; _gp.network = o.network;
  _gp.skew = (Number(o.serverNow) || Date.now()) - Date.now(); _gp.expMs = Number(o.expiresAt) || (gpNow() + GP_ORDER_MS);
  _gp.submitted = false; _gp.finished = false; _gp.busy = false;
  var net = String(o.network || ''), amt = String(Math.round(_gp.amount)), usdt = String(o.usdtAmount || ''), isCoin = mwpIsCoin(net), coinKey = net === 'USDT BEP20' ? 'BEP20' : 'TRC20';
  var shown = String(o.label || net);
  gpHeadArt();
  _gp.coin = isCoin;
  $('gpCopySub').innerHTML = isCoin ? 'Copy this <b>' + esc(shown) + '</b> address and make payment' : 'Copy this <b>' + esc(shown) + '</b> account and make payment';
  $('gpAcctLab').textContent = isCoin ? shown + ' Address:' : shown + ' Account:';
  var holder = !isCoin && o.accountName ? o.accountName : '';
  $('gpNameLab').style.display = holder ? '' : 'none'; $('gpNameRow').style.display = holder ? '' : 'none'; $('gpName').textContent = holder;
  $('gpMineSec').style.display = !isCoin && o.payerPhone ? '' : 'none'; $('gpMine').textContent = o.payerPhone || '';
  $('gpAcct').className = 'gp-big addr';
  $('gpSms').placeholder = isCoin ? 'Transaction hash (TXID)' : 'You have sent ' + cur() + ' xxx to xxx xxx, 256xxxxx9263 on 0000-00-00 00:00:00, fee: 0. Reason: Testing. New balance: xxx. ID :302xxxxx057.';
  $('gpFillT').textContent = isCoin ? 'Paste the transaction hash (TXID) of your transfer' : 'Fill in the payment SMS or transaction ID';
  $('gpLoseT').textContent = isCoin ? 'A wrong hash, or a transfer on another network, will result in payment loss.' : 'Filling in the wrong payment SMS/transaction ID will result in payment loss.';
  $('gpCur2').textContent = cur(); $('gpCur3').textContent = cur();
  $('gpAmt2').textContent = numGroup(_gp.amount, false);
  $('gpUsdtBox').style.display = isCoin ? '' : 'none'; $('gpUsdt').textContent = usdt;
  $('gpAcct').textContent = o.accountNumber || '';
  // The QR code of the address (drawn from the path the server made), with the coin picture in the middle (USDT only).
  var qrBox = $('gpQr');
  if (isCoin && o.qr && o.qr.d && o.qr.n) {
    var logoPct = Math.round(((o.qr.r || 4) * 2 * 0.78) / (o.qr.n + 8) * 1000) / 10;
    qrBox.innerHTML = '<svg viewBox="0 0 ' + (o.qr.n + 8) + ' ' + (o.qr.n + 8) + '" role="img" aria-label="QR code of the wallet address"><rect width="100%" height="100%" fill="#fff"/><path transform="translate(4 4)" fill="#000" d="' + esc(o.qr.d) + '"/></svg><img style="width:' + logoPct + '%;height:' + logoPct + '%" src="' + (net === 'USDT BEP20' ? PGP_IMG.bep20 : PGP_IMG.trc20) + '" alt="">';
    qrBox.style.display = '';
  } else { qrBox.innerHTML = ''; qrBox.style.display = 'none'; }
  var steps;
  if (isCoin) {
    $('gpHow').innerHTML = 'How to pay with <b>USDT (' + coinKey + ')</b>';
    steps = ['1: Open your wallet or exchange', '2: Choose <b>Send</b> or <b>Withdraw</b> and the coin <b>USDT</b>', '3: Choose the network <b>' + coinKey + '</b> (not any other network)', '4: Paste the address above and enter <b>' + esc(usdt) + '</b> USDT', '5: Send, then copy the transaction hash (TXID) and paste it on this page'];
  } else {
    var acct = esc(o.accountNumber || '');
    if (/^airtel$/i.test(net)) {
      $('gpHow').innerHTML = 'How to transfer using （<b>AIRTEL to AIRTEL</b>）';
      steps = ['1: Dial <b>*185#</b>', '2: Select <b>1</b> Send money', '3: Select <b>1</b> Airtel Number', '4: Enter Airtel Number <b>' + acct + '</b>', '5: Enter Reason', '6: Enter Amount <b>' + amt + '</b>', '7: Enter your <b>PIN</b> code'];
    } else if (/^mtn$/i.test(net)) {
      $('gpHow').innerHTML = 'How to transfer using （<b>MTN to MTN</b>）';
      steps = ['1: Dial <b>*165#</b>', '2: Select <b>1</b> Send Money', '3: Select <b>1</b> Mobile User', '4: Enter number <b>' + acct + '</b>', '5: Enter Amount <b>' + amt + '</b>', '6: Enter Reason', '7: Enter your <b>PIN</b> code'];
    } else {
      $('gpHow').innerHTML = 'How to pay with <b>' + esc(shown) + '</b>';
      steps = ['1: Open the app you pay with', '2: Choose <b>Send</b> or <b>Pay</b> and enter the number above', '3: Enter the amount <b>' + cur() + ' ' + amt + '</b>', '4: Send, then copy the transaction ID from the message you get', '5: Tap Refresh, then enter the transaction ID here and tap Submit'];
    }
  }
  $('gpSteps').innerHTML = steps.map(function(t, i){ return '<li' + (i === 1 ? ' class="gap"' : '') + '>' + t + '</li>'; }).join('');
  var paid = $('gpPaid'); paid.className = 'gp-paidv'; $('gpPaidN').textContent = '0';
  var note = document.querySelector('#pcGpPay .gp-note'); if (note) note.innerHTML = 'The payment is expected to be successful in 2-10 minutes.<br> Click to refresh the results.';
  var rb = $('gpRefresh'); rb.textContent = 'Refresh'; rb.classList.remove('paid'); rb.disabled = false; rb.onclick = gpRefresh;
  $('gpSms').value = ''; $('gpSms').readOnly = false;
  // "Get results faster" is NOT on the page at first: it slides in after the first tap on Refresh (gpReveal)
  _gp.revealed = false;
  var fs = $('gpFaster'); fs.style.display = 'none'; fs.style.maxHeight = ''; fs.style.opacity = ''; fs.style.overflow = ''; fs.style.transition = '';
  $('gpLose').style.display = ''; $('gpSubmit').style.display = '';
  fs.classList.remove('sent'); $('gpSentMsg').style.display = 'none';
  $('gpDone').classList.remove('show'); $('gpExpired').classList.remove('show');
  var ov = $('pcGpPay');
  ov.classList.remove('gp-pop');
  if (skeleton) {
    ov.classList.add('gp-skel');
    gpShow('pcGpPay', true);
    clearTimeout(_gp.skelT);
    _gp.skelT = setTimeout(function(){
      ov.classList.remove('gp-skel'); ov.classList.add('gp-pop');
      gpLoading(false); var b = $('gpConfirm'); if (b) b.disabled = false; $('pcGpPick').classList.remove('busy');
      setTimeout(function(){ ov.classList.remove('gp-pop'); }, 900);
    }, 520);
  } else { ov.classList.remove('gp-skel'); gpShow('pcGpPay'); }
  gpTick();
  clearInterval(_gp.timer); clearInterval(_gp.poll);
  _gp.timer = setInterval(gpTick, 250);
  _gp.poll = setInterval(function(){ if (!document.hidden) gpCheck(false); }, 7000);
}
function gpTick(){
  var rem = _gp.expMs - gpNow(); if (rem < 0) rem = 0;
  var s = Math.floor(rem / 1000), hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  var txt = (hh < 10 ? '0' : '') + hh + (mm < 10 ? '0' : '') + mm + (ss < 10 ? '0' : '') + ss;
  if (txt !== _gpDigits) {
    _gpDigits = txt;
    var el = $('gpTimer'), cells = el ? el.querySelectorAll('i') : [];
    for (var i = 0; i < cells.length && i < 6; i++) cells[i].textContent = txt.charAt(i);
    if (el) el.classList.toggle('low', rem > 0 && rem < 120000);
  }
  if (rem <= 0 && !_gp.submitted && !_gp.finished) gpExpired();
}
var _geHTML = '<svg class="ge-svg" viewBox="285 575 500 450" aria-hidden="true"><defs><linearGradient id="geArc" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f5dd9b" stop-opacity="0"/><stop offset=".45" stop-color="#f2d27f" stop-opacity=".9"/><stop offset="1" stop-color="#f5dd9b" stop-opacity="0"/></linearGradient><linearGradient id="gePap" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde9df"/><stop offset=".6" stop-color="#f9c9b6"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><linearGradient id="geHand" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fdd2c2"/><stop offset="1" stop-color="#f6a592"/></linearGradient><linearGradient id="geCuff" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a9dcf6"/><stop offset="1" stop-color="#78bfee"/></linearGradient><radialGradient id="geFace" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#f6e6e6"/></radialGradient><linearGradient id="geRed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff5d55"/><stop offset="1" stop-color="#d81f1f"/></linearGradient></defs><path d="M470 592A212 212 0 0 1 565 1012" fill="none" stroke="url(#geArc)" stroke-width="4" stroke-linecap="round"/><path d="M300 848Q300 832 325 838L480 862L598 884Q604 924 562 944Q520 954 470 946Q415 938 398 962V1008Q402 1024 430 1022L560 1016" fill="url(#gePap)"/><path d="M500 718L656 750L612 802L522 792Z" fill="#fdeae0"/><path d="M356 864L440 890M520 748L604 770M508 790L580 812" stroke="#ecbaa9" stroke-width="7" stroke-linecap="round" opacity=".75"/><path d="M292 745H340Q362 758 362 800V842Q330 836 306 816Q292 792 292 745Z" fill="url(#geCuff)"/><path d="M322 742Q306 684 346 644Q392 616 432 634Q458 652 448 690L470 700L500 704Q522 710 526 732Q530 760 508 776Q530 792 526 812Q516 842 482 842L402 844Q332 832 322 742Z" fill="url(#geHand)"/><path d="M500 704Q522 710 526 732M508 776Q530 792 526 812" fill="none" stroke="#eaa08c" stroke-width="3" opacity=".6"/><circle cx="432" cy="764" r="74" fill="url(#geRed)"/><circle cx="432" cy="764" r="53" fill="url(#geFace)"/><circle cx="432" cy="764" r="53" fill="none" stroke="#f0d6d6" stroke-width="3"/><circle cx="432" cy="669" r="14" fill="none" stroke="#e24444" stroke-width="7"/><rect x="424" y="680" width="16" height="14" rx="3" fill="#d92b2b"/><path d="M432 764L407 736" stroke="#2c2c2c" stroke-width="7" stroke-linecap="round"/><path d="M432 764L456 722" stroke="#e53935" stroke-width="3.5" stroke-linecap="round"/><circle cx="432" cy="764" r="8" fill="#fff" stroke="#222" stroke-width="4"/><path d="M498 704Q522 706 528 730Q532 758 510 774" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M512 776Q534 792 528 814Q518 840 486 842" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M470 818Q505 826 490 842" fill="none" stroke="url(#geHand)" stroke-width="26" stroke-linecap="round"/><path d="M581 666L605 642M604 688L641 678M597 711L618 719" stroke="#22a0f0" stroke-width="13" stroke-linecap="round"/></svg>';
function gpExpired(){
  _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); gpClearResume();
  var art = $('geArt'); if (art && !art.firstChild) art.innerHTML = _geHTML;
  var e = $('gpExpired'); if (e) e.classList.add('show');
}
// A tap anywhere on it closes the pages and goes back to the Deposit page to start a new recharge.
function gpExpiredClose(){
  var e = $('gpExpired'); if (e) e.classList.remove('show');
  gpLeave(false);
}
var GP_TICK = '<svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="40" fill="#2fb457"/><path d="M24 43l12 12 25-27" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
var GP_CROSS = '<svg viewBox="0 0 84 84"><circle cx="42" cy="42" r="40" fill="#e0413f"/><path d="M28 28l28 28M56 28L28 56" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/></svg>';
function gpDialog(kind, title, text){
  $('gpDonePic').innerHTML = kind === 'tick' ? GP_TICK : GP_CROSS; $('gpDoneT').textContent = title; $('gpDoneP').textContent = text;
  $('gpDoneBtn').onclick = kind === 'tick' ? gpFinish : function(){ gpLeave(false); };
  $('gpDone').classList.add('show');
}
/* ---- the transaction hash block slides in after the first Refresh (the owner's recording), and the page scrolls to it only if it is below the screen ---- */
function gpReveal(){
  if (_gp.revealed) return; _gp.revealed = true;
  var el = $('gpFaster'); if (!el) return;
  el.style.display = '';
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion:reduce)').matches;
  if (!reduce) {
    var h = el.scrollHeight;
    el.style.overflow = 'hidden'; el.style.maxHeight = '0px'; el.style.opacity = '0'; el.style.transition = 'none';
    void el.offsetHeight;
    el.style.transition = 'max-height .5s cubic-bezier(.22,.8,.3,1), opacity .45s ease .08s';
    el.style.maxHeight = h + 'px'; el.style.opacity = '1';
    setTimeout(function(){ el.style.maxHeight = ''; el.style.overflow = ''; el.style.transition = ''; el.style.opacity = ''; }, 650);
  }
  setTimeout(function(){
    var b = $('gpSubmit'); if (!b || b.style.display === 'none') b = $('gpSms');
    var r = b.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 8) { try { b.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { b.scrollIntoView(); } }
  }, reduce ? 0 : 560);
}
/* ---- Refresh: where is this order now? ---- */
/* ---- Refresh: where is this order now? ---- */
async function gpCheck(manual){
  if (!_gp.order || _gp.finished || _gp.busy) return;
  if (manual) { _gp.busy = true; $('gpRefresh').disabled = true; gpLoading(true); }
  var r;
  try { r = await post('/deposit/manual/status', manual && _gp.submitted ? { depositId: _gp.order.depositId, check: true } : { depositId: _gp.order.depositId }); }
  catch (_) { r = null; }
  finally { if (manual) { gpLoading(false); _gp.busy = false; $('gpRefresh').disabled = false; } }
  if (!r || !_gpActive || !_gp.order || _gp.finished) return;
  if (r.status !== 'success') { if (manual) gpToast(r.message || 'Could not check the payment right now'); return; }
  if (r.state === 'matched') {
    _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); gpClearResume();
    gpPaidUi(r.amountPaid || _gp.amount);
    return;
  }
  if (r.state === 'failed') {
    _gp.finished = true; clearInterval(_gp.timer); clearInterval(_gp.poll); gpClearResume();
    gpDialog('cross', 'Payment Not Completed', r.message || 'This payment was not completed.');
    return;
  }
  if (r.state === 'review') { _gp.revealed = true; $('gpFaster').style.display = ''; if (!_gp.submitted) gpSent(false); if (manual && r.message) gpToast(r.message); return; }
  if (r.state === 'expired' && !_gp.submitted) { gpExpired(); return; }
  if (manual) gpReveal();   // nothing paid yet: no message, the box just slides in
}
function gpRefresh(){ gpCheck(true); }
// Paid: the amount shows with a green tick and the Refresh button turns into "Paid" (a tap on it goes back to the app). The wallet is refreshed behind it.
function gpPaidUi(amount){
  $('gpPaidN').textContent = numGroup(Number(amount) || 0, false); $('gpPaid').classList.add('ok');
  var note = document.querySelector('#pcGpPay .gp-note'); if (note) note.innerHTML = 'Your payment was received.<br> Your wallet has been credited.';
  var b = $('gpRefresh'); b.textContent = 'Paid'; b.classList.add('paid'); b.disabled = false; b.onclick = gpFinish;
  gpToast('Payment received. Your wallet has been credited.');
  try { refreshAfterWithdraw(); } catch (_) {}
}
/* ---- the transaction hash / payment SMS ---- */
function gpSent(withToast){
  _gp.submitted = true; gpClearResume();
  $('gpSms').readOnly = true; $('gpLose').style.display = 'none'; $('gpSubmit').style.display = 'none';
  $('gpFaster').classList.add('sent'); $('gpSentMsg').style.display = '';
  if (withToast) gpToast('Submitted. Tap Refresh to see the result.');
}
async function gpSend(){
  if (!_gp.order || _gp.busy || _gp.finished) return;
  var hash = $('gpSms').value.trim();
  if (!hash) { gpToast(_gp.coin === false ? 'Please enter payment SMS' : 'Please enter the transaction hash (TXID)'); return; }
  _gp.busy = true; gpLoading(true);
  var r, t0 = Date.now();
  try {
    r = await post('/deposit/manual/submit', hash.length > 60 && _gp.coin === false ? { depositId: _gp.order.depositId, sms: hash } : { depositId: _gp.order.depositId, txnId: hash });
    // A hash that was already used does nothing at all: the Submit button loads for a moment, then simply stops.
    if (r && r.code === 'USED') await new Promise(function(ok){ setTimeout(ok, Math.max(0, 1500 - (Date.now() - t0))); });
  } catch (_) { r = null; }
  finally { gpLoading(false); _gp.busy = false; }
  if (!r || !_gpActive) return;
  if (r.code === 'USED') return;
  if (r.status === 'success') { gpSent(true); return; }
  gpToast(r.message || 'Could not submit. Please try again');
}
/* ---- coming back to an unfinished order ---- */
function gpSave(o){
  if (!STATE || !o) return;
  try { localStorage.setItem(MWP_KEY, JSON.stringify({ uid: mwpWho(), depositId: o.depositId, amount: o.amount, network: o.network, at: Date.now() })); } catch (e) {}
}
function gpClearResume(){ try { localStorage.removeItem(MWP_KEY); } catch (e) {} }


window.submitDeposit = async function(){
  const submitBtn = $('depSubmitBtn');
  if (!submitBtn || submitBtn.disabled || !$('depAmount')) return;
  if (_mwp.group === 'manual') return gpStart();   // Manual Pay: MTN / Airtel / USDT, on the two payment pages above
  const amount = parseMoneyInput($('depAmount').value);
  if (!amount || amount <= 0) return notify('Please enter the Deposit amount');
  // The minimum is checked here first so a short amount fails at once; the server checks it again.
  const s = STATE.settings || {};
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX(s.minDeposit));
  // The number the mobile money prompt goes to, typed right here on the Deposit page.
  const phoneBox = $('depPhone');
  if (!phoneBox || !String(phoneBox.value).trim()) { if (phoneBox) phoneBox.focus(); return notify('Please enter the Payment Number'); }
  const phone = cleanPhone(phoneBox.value);
  if (!phone) return notify('Enter a valid ' + regionName() + ' mobile number.');
  const netBtn = document.querySelector('#depNets button.on');
  if (!netBtn) return notify('Please choose MTN Mobile Money or Airtel Money');
  const network = netBtn.dataset.n;
  // Pay starts the payment straight away (no second payment page): the phone number and provider go sealed to the server, which sends the prompt,
  // and the polling screen takes over. The button turns grey with "Loading" and the loading box shows until the server has answered.
  ckPayLoading(submitBtn, true);
  ckLoadBegin();
  const seq = window._sheetSeq;   // which sheet this tap belongs to
  let r;
  try { r = await pgSealedPost('/deposit/marzpay', { amount, phone, network }); }
  catch (_) { r = null; }
  finally { ckLoadEnd(); ckPayLoading(submitBtn, false, 'Pay ' + numGroup(amount, false)); }
  if (r && r.stale) return;
  if (!r || r.status !== 'success' || !r.depositId) return notify((r && r.message) || 'Could not start the payment. Please try again.');
  // The member backed out while the prompt was being sent: the payment still goes through on its own, so say nothing more here.
  if (!($('depSubmitBtn') === submitBtn && _openSheetTitle === 'Deposit' && window._sheetSeq === seq)) { refreshTransactionsCache().catch(() => {}); return; }
  // Closing the Deposit page takes its own history step away a moment later (history.back()). That step must be let through without closing the
  // polling screen that opens right now, or the prompt is sent and the member sees nothing.
  const hadStep = !!(history.state && history.state.sheet);
  closeSheet({ fromAction: true });
  if (hadStep) _dlgIgnore();
  openDepositPolling(r.depositId, r.reference || '', { amount, phone, network });
};
// ── THE POLLING SCREEN ──
// After Pay on the Deposit page the mobile money prompt is on the member's phone and this screen waits for the provider's answer (a real status
// read every 1.5 s, then every 4 s). On success the "Success" tick shows and the app goes back to Home by itself. There is no separate payment
// page any more: the phone number and provider are typed on the Deposit page itself.
var _pg = { view: '', depositId: '', reference: '', amount: 0, phone: '', network: '', token: 0 };
// Chrome offers "Use saved password?" on any phone-looking box when the page also holds a password box (the sign-in and change-password boxes sit
// in the same document). While the payment page is open those password boxes are switched off, so there is nothing to pair the phone box with.
function pgLockPasswordBoxes(on){
  try {
    if (on) document.querySelectorAll('input[type=password]').forEach(i => { if (!i.disabled && !$('payScreen').contains(i)) { i.disabled = true; i.setAttribute('data-pg-off', '1'); } });
    else document.querySelectorAll('input[data-pg-off]').forEach(i => { i.disabled = false; i.removeAttribute('data-pg-off'); });
  } catch (_) {}
}
function pgOpen(){ const el = $('payScreen'); return !!(el && el.classList.contains('show')); }
// "Pay" is part of the page's name and is fixed; the brand in front of it is the admin's name for the app, so "PersonalCare Pay" becomes "<new name> Pay" everywhere here.
function pgBrand(){ return esc(brandName()) + ' Pay'; }
function pgTitle(){ return brandName() + ' Pay'; }
function pgMoney(n){ return esc(cur()) + ' ' + numGroup(Number(n) || 0, false); }
var _pgTick = 0;
function pgStopTimer(){ if (_pgTick) { clearInterval(_pgTick); _pgTick = 0; } }
function pgSet(view, html){
  pgStopTimer();
  _pg.view = view;
  const body = $('pgBody'); if (body) body.innerHTML = html;
  const el = $('payScreen'); if (el) el.scrollTop = 0;
}
// ── The views of the polling screen: the app's own look (blue header with an X, white cards), a ripple loader, three steps and the details ──
var PP_PHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6.5" y="2.8" width="11" height="18.4" rx="2.6"/><path d="M10.6 18h2.8"/></svg>';
var PP_TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.6l4.6 4.6L19 7.4"/></svg>';
var PP_CROSS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>';
var PP_CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path d="M12 7.4V12l3.2 2"/></svg>';
function ppPhone(p){ const t = String(p || ''); const m = /^(\+\d{3})(\d{3})(\d{3})(\d{3})$/.exec(t); return m ? m.slice(1).join(' ') : t; }
function ppLoader(){ return '<div class="pp-ld" aria-hidden="true"><i></i><i></i><i></i><span class="pp-disc">' + PP_PHONE + '</span></div>'; }
function ppSteps(now){   // now: 2 = waiting for the member to approve, 4 = all three done
  const li = (n, text, extra) => `<li class="${n < now ? 'done' : n === now ? 'now' : ''}"><span class="pp-dot">${n < now ? PP_TICK : n}</span><span>${text}${extra || ''}</span></li>`;
  return '<ul class="pp-steps">' + li(1, 'Request sent to your provider') + li(2, 'Approve the prompt on your phone', now === 2 ? '<span class="pp-dots"><b></b><b></b><b></b></span>' : '') + li(3, 'Money added to your wallet') + '</ul>';
}
function ppRows(){
  const r = String(_pg.reference || ''), rows = [];
  if (_pg.amount) rows.push(['Amount', pgMoney(_pg.amount)]);
  if (_pg.phone) rows.push(['Payment Number', esc(ppPhone(_pg.phone))]);
  if (_pg.network) rows.push(['Provider', esc(_pg.network)]);
  if (r) rows.push(['Reference', esc(r.length > 22 ? r.slice(0, 20) + '…' : r)]);
  return rows.length ? '<div class="pp-card"><dl class="pp-rows">' + rows.map(x => `<div><dt>${x[0]}</dt><dd>${x[1]}</dd></div>`).join('') + '</dl></div>' : '';
}
function pgShowInitiated(){
  pgSet('initiated', `<div class="pp-card pp-center">${ppLoader()}<h2>Approve on your phone</h2>${_pg.amount ? `<p class="pp-amt">${pgMoney(_pg.amount)}</p>` : ''}<p class="pp-msg">A mobile money prompt was sent${_pg.phone ? ' to <b>' + esc(ppPhone(_pg.phone)) + '</b>' : ''}. Enter your PIN to approve it.</p></div>
    <div class="pp-card">${ppSteps(2)}</div>${ppRows()}
    <p class="pp-note">Your payment is detected automatically. You can close this screen with the X: once you approve, the money is added to your wallet anyway.</p>`);
}
function pgShowUnknown(){
  pgSet('unknown', `<div class="pp-card pp-center"><div class="pp-res wait">${PP_CLOCK}</div><h2>Still waiting</h2><p class="pp-msg">The payment has not been confirmed yet and nothing is lost. If you approve it, your balance updates on its own; you can also look in your records later.</p><button class="pp-btn" type="button" onclick="pgHome()">Back to Home</button></div>${ppRows()}`);
}
function pgShowFailed(msg){
  pgSet('failed', `<div class="pp-card pp-center"><div class="pp-res bad">${PP_CROSS}</div><h2 style="color:#e0334c">Payment failed</h2><p class="pp-msg">${esc(msg || 'The payment did not go through. Nothing was taken from you.')}</p><button class="pp-btn" type="button" onclick="pgAgain()">Try again</button><button class="pp-btn ghost" type="button" onclick="pgHome()">Back to Home</button></div>${ppRows()}`);
}
function pgShowDone(){
  pgSet('done', `<div class="pp-card pp-center"><div class="pp-res ok">${PP_TICK}</div><h2 style="color:#17a85a">Deposit received</h2>${_pg.amount ? `<p class="pp-amt">${pgMoney(_pg.amount)}</p>` : ''}<p class="pp-msg">Your payment was approved and the money has been added to your wallet.</p><button class="pp-btn" type="button" onclick="pgHome()">Back to Home</button></div><div class="pp-card">${ppSteps(4)}</div>${ppRows()}`);
}
window.openDepositPolling = function(depositId, reference, info){
  const el = $('payScreen'); if (!el) return;
  const token = ++_pg.token;
  info = info || {};
  _pg = { view: 'initiated', depositId: String(depositId), reference: String(reference || ''), amount: Number(info.amount) || 0, phone: String(info.phone || ''), network: String(info.network || ''), token };
  el.classList.add('show'); el.setAttribute('aria-hidden', 'false');
  try { document.title = pgTitle(); } catch (_) {}
  pgLockPasswordBoxes(true);
  lockBodyScroll();
  if (!(history.state && history.state.sheet)) dlgOpened();
  setTimeout(() => { if (pgOpen() && !(history.state && history.state.dlg)) dlgOpened(); }, 700);
  pgShowInitiated();
  refreshTransactionsCache().catch(() => {});
  pgPoll(String(depositId), token);
};
window.closePaymentPage = function(){
  if (!pgOpen()) return;
  _pg.token++; pgStopTimer();
  const el = $('payScreen'); el.classList.remove('show'); el.setAttribute('aria-hidden', 'true');
  try { document.title = brandName(); } catch (_) {}
  pgLockPasswordBoxes(false);
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
  dlgClosed();
};
window.pgHome = function(){
  closePaymentPage();
  try { navigatePage('home'); } catch (_) {}
  // The balance is read again so Home shows the deposit that has just landed.
  (async () => { try { const a = await api('/account'); if (a.status === 'success') { STATE.account = a.account; try { patchHomeBalances(); } catch (_) {} } await refreshTransactionsCache(); if (STATE.page === 'home') renderHome(); } catch (_) {} })();
};
window.pgAgain = function(){ closePaymentPage(); setTimeout(() => { try { openDepositSheet(); } catch (_) {} }, 450); };
// The payment request is sealed before it leaves the phone (the server's pay-seal.js opens it): ECDH P-256 with a fresh key for every payment, an
// AES-256-GCM box around the order number, phone and provider, a time stamp and a one-time random number. The answer comes back sealed with the same
// key. The browser only offers this on HTTPS; on the plain-HTTP design preview it goes the ordinary way.
function pgB64u(u8){ let s = ''; for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function pgUnB64u(t){ const s = atob(String(t).replace(/-/g, '+').replace(/_/g, '/')); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
async function pgSealedPost(path, body, again){
  const w = window, sub = w.crypto && w.crypto.subtle;
  if (!sub || w.isSecureContext === false) return post(path, body);
  const k = await api('/pay/key');
  if (!k || k.status !== 'success' || !k.jwk) return (k && k.status === 'error') ? k : { status: 'error', message: 'Could not start the payment. Please try again.' };
  const enc = new TextEncoder();
  const server = await sub.importKey('jwk', k.jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const mine = await sub.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const aes = await sub.importKey('raw', await sub.digest('SHA-256', await sub.deriveBits({ name: 'ECDH', public: server }, mine.privateKey, 256)), 'AES-GCM', false, ['encrypt', 'decrypt']);
  const epk = pgB64u(new Uint8Array(await sub.exportKey('raw', mine.publicKey)));
  const iv = w.crypto.getRandomValues(new Uint8Array(12)), nonce = pgB64u(w.crypto.getRandomValues(new Uint8Array(18)));
  const ct = new Uint8Array(await sub.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(k.kid + '.' + epk) }, aes, enc.encode(JSON.stringify(Object.assign({ ts: ckNow(), nonce }, body)))));
  const r = await post(path, { sealed: { kid: k.kid, epk, iv: pgB64u(iv), ct: pgB64u(ct) } });
  if (r && r.code === 'SEAL_KEY' && !again) return pgSealedPost(path, body, true);   // the server restarted and has a new key
  if (r && r.sealed) {
    try {
      const plain = await sub.decrypt({ name: 'AES-GCM', iv: pgUnB64u(r.sealed.iv), additionalData: enc.encode(k.kid + '.res') }, aes, pgUnB64u(r.sealed.ct));
      return JSON.parse(new TextDecoder().decode(plain));
    } catch (_) { return { status: 'error', message: 'Could not read the answer. Check Records before trying again.' }; }
  }
  return r;
}
// One status read at a time (the same single-flight read the old status page used), a first check at 1 s, then every 1.5 s for 70 s, then every
// 4 s for 3 more minutes: a payment approved late still turns the page into its result.
async function pgPoll(depositId, token){
  const began = Date.now();
  await new Promise(r => setTimeout(r, DEP_POLL_FIRST_MS));
  while (Date.now() - began < 70000) {
    const t0 = Date.now();
    if (token !== _pg.token || !pgOpen()) return;
    const r = await depositStatusHold(depositId);
    if (token !== _pg.token || !pgOpen()) return;
    if (await pgApply(r, token)) return;
    const spent = Date.now() - t0;
    if (spent < DEP_POLL_EVERY_MS) await new Promise(r2 => setTimeout(r2, DEP_POLL_EVERY_MS - spent));
  }
  if (token !== _pg.token || !pgOpen()) return;
  pgShowUnknown();
  const until = Date.now() + 180000;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 4000));
    if (token !== _pg.token || !pgOpen()) return;
    const r = await depositStatusHold(depositId);
    if (token !== _pg.token || !pgOpen()) return;
    if (await pgApply(r, token)) return;
  }
}
async function pgApply(r, token){
  if (!r || r.status !== 'success') return false;
  if (r.state === 'matched') {
    refreshTransactionsCache().catch(() => {});
    _pg.token++;    // the poll loops stop; the Deposit received view stays up for a few seconds, or until Back to Home
    pgShowDone();
    (async () => { try { const a = await api('/account'); if (a.status === 'success') { STATE.account = a.account; try { patchHomeBalances(); } catch (_) {} } } catch (_) {} })();
    setTimeout(() => { if (pgOpen() && _pg.view === 'done') pgHome(); }, 6000);
    return true;
  }
  if (r.state === 'failed') { refreshTransactionsCache().catch(() => {}); pgShowFailed(r.message); return true; }
  return false;
}
// Owner: "callback speed is low, so try to make the system solid and faster
// validation on payments."
//
// The old loop slept a flat 3s BEFORE its first check, so even a member who
// approved the prompt instantly watched a screen that said nothing for three
// seconds -- and every later tick was 3s too. Two changes, and neither asks
// the provider for more than it needs:
//
//   * the FIRST check is at 1.2s. That is the case worth optimising: the
//     member had the prompt open and approved it immediately.
//   * later checks are 1.5s apart (owner, 2026-10-08; was 2.5s, the cadence PesaJet's own SDK
//     uses in pollUntilComplete.
//
// The 60-second budget is unchanged -- 24 ticks at the new spacing is the same
// wall-clock window, so nothing gives up on a payment any sooner than before.
var DEP_POLL_FIRST_MS = 700;
var DEP_POLL_EVERY_MS = 1000;
async function pollDepositStatus(depositId){
  _depActiveDepositId = depositId;
  _depPollDone = false;
  // Ticks are 1.5 s apart MEASURED FROM THE START OF EACH TICK (a slow answer no longer pushes the next check further away), and the
  // budget is 70 s of the wall clock, not 24 ticks however long each took.
  const began = Date.now();
  await new Promise(r => setTimeout(r, DEP_POLL_FIRST_MS));
  while (Date.now() - began < 70000) {
    const tickStart = Date.now();
    // A Verify tap may have settled it between ticks -- stop rather than
    // firing another provider call for an answer already in hand.
    if (_depPollDone) return;
    // Superseded: the member backed out of this recharge and started another
    // one, so a newer poll owns the screen now. Without this, THIS loop would
    // keep running for its full 60s and write deposit A's result over deposit
    // B's page -- and, worse than the old code, would set the shared
    // _depPollDone and stop B's loop as well. Same shape as the bug already
    // documented on the manual-pay poll.
    if (_depActiveDepositId !== depositId) return;
    const r = await depositStatusHold(depositId);
    if (_depPollDone) return;
    if (_depActiveDepositId !== depositId) return;
    if (await applyDepositStatusResult(r)) return;
    // Answered at once (nothing to hold on, or an error): pace the next ask. A held answer already took its time.
    const spent = Date.now() - tickStart;
    if (spent < DEP_POLL_EVERY_MS) await new Promise(r2 => setTimeout(r2, DEP_POLL_EVERY_MS - spent));
  }
  // Ending the loop is the autopoll giving up on its own ~60s budget, not the
  // payment being over -- _depPollDone stays false on purpose so Verify keeps
  // working on this deposit afterwards.
  if (!_depPollDone) { setDepositStatusUnknown(); slowDepositWatch(depositId); }
}
// The fast poll gives up after 70 s but the server keeps watching a payment for 2 minutes and the reconciler for longer: keep asking every few
// seconds for 3 more minutes so a payment approved late still turns the page into its result (Success or Failed) instead of staying on "Still waiting".
async function slowDepositWatch(depositId){
  const until = Date.now() + 180000;
  while (Date.now() < until) {
    await new Promise(r => setTimeout(r, 4000));
    if (_depPollDone || _depActiveDepositId !== depositId) return;
    if (!$('depStatusBg') || !$('depStatusBg').classList.contains('show')) continue;
    const r = await depositStatusHold(depositId);
    if (_depPollDone || _depActiveDepositId !== depositId) return;
    if (await applyDepositStatusResult(r)) return;
  }
}

// Cache-first: STATE.bankAccounts is prefetched at login. Deliberately does
// NOT quietly repaint once the background re-fetch lands (unlike Home/Team/
// Products) -- this sheet has live input fields (amount, PIN) and silently
// replacing them out from under someone mid-entry would be a much worse bug
// than a slightly-stale account list. The background fetch still keeps
// STATE.bankAccounts current for the NEXT time this sheet opens.
// Which saved wallet THIS withdrawal goes to, now that more than one can
// exist. null means "no explicit pick yet" -- witSelectedWallet() then
// falls back to the first saved one, so a member with only one wallet (the
// common case) never sees a picker or has to choose anything.
function witSelectedWallet(){ return (STATE.bankAccounts || [])[0] || null; }
window.openWithdrawSheet = async function(){
  const s = STATE.settings || {};
  openSheet('Withdraw', '');
  // Paint the actual withdrawal page immediately. Waiting for /bank/list
  // left a transparent-looking empty sheet over Home on a cold open.
  paintWithdrawSheet(s);
  $('sheetBg').classList.add('ck-wd-page');
  { const b = $('witBalance'); if (b) { b._v = 0; ckTween(b, Number((STATE.account || {}).walletBalance) || 0, v => numGroup(v, true), ckBalanceMs()); } }
  const amountField = $('witAmount');
  const r = await api('/bank/list');
  if (_openSheetTitle !== 'Withdraw' || $('witAmount') !== amountField) return;
  if (r.status === 'success' && Array.isArray(r.accounts)) {
    STATE.bankAccounts = r.accounts;
    // Only the wallet block -- never #witAmount or anything else on the
    // page, per this function's own standing rule (see the comment above
    // it): a member may already be mid-typing an amount by the time this
    // background fetch lands.
    const block = $('witWalletBlock');
    if (block) block.innerHTML = witWalletBlockHtml(s);
    try { syncWithdrawReceiveAmt(); } catch (_) {}
    const submitBtn = $('witSubmitBtn');
    if (submitBtn) { submitBtn.disabled = _withdrawSubmitting; const ss = submitBtn.closest && submitBtn.closest('.ck-slide'); if (ss) ss.classList.toggle('ld', _withdrawSubmitting); }
  }
};
// ── The withdraw window, client side ────────────────────────────────────
// Mirrors server.js's withdrawWindowState()/hhmmLabel(). The SERVER decides;
// this only tells the member what the rule is before they type an amount, and
// saves them a round trip when it is plainly shut.
//
// What was here before was worse than nothing: a hardcoded "Withdrawal time:
// 06:00:00 - 17:00:00." that no code enforced, so the app quietly promised
// hours it did not keep. If the window is off, the line now says withdraw is
// open any time, because that is the truth.
var _WIT_HHMM = /^(\d{1,2}):(\d{2})$/;
function witMinutes(v){
  const m = _WIT_HHMM.exec(String(v == null ? '' : v).trim());
  if (!m) return null;
  const h = Number(m[1]), mi = Number(m[2]);
  return (h > 23 || mi > 59) ? null : h * 60 + mi;
}
// 24-hour, matching server.js's hhmmLabel() and every other clock in this
// app. It was 12-hour AM/PM, which disagreed with the ledger and the plan
// countdown, did not look like the 18:00 the owner typed into the admin
// panel, and spliced two untranslatable English words into a sentence the
// translator had already translated.
function witClock(v){
  const t = witMinutes(v);
  if (t == null) return '';
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
function withdrawWindow(s){
  const from = witMinutes(s && s.withdrawOpenFrom), to = witMinutes(s && s.withdrawOpenTo);
  if (!(s && s.withdrawWindowEnabled) || from == null || to == null || from === to)
    return { enabled: false, open: true, from: '', to: '' };
  const d = new Date(ckNow() + tzOffMs());   // the region's clock, as the server judges it (the SERVER's time, not the phone's)
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  // The window may WRAP past midnight -- 18:00 to 17:00 is his own example.
  const open = from < to ? (now >= from && now < to) : (now >= from || now < to);
  return { enabled: true, open, from: witClock(s.withdrawOpenFrom), to: witClock(s.withdrawOpenTo) };
}
// The one wallet card and the Bind Wallet button (one wallet per member; the
// Wallet page edits it in place). Isolated so openWithdrawSheet()'s post-fetch
// update can repaint only this block, never #witAmount.
function witWalletBlockHtml(s){
  const w = witSelectedWallet();
  const gear = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>';
  return `<div id="witWallet" class="ck-wrows">
      <div class="ck-wrow"><span>Real Name</span><em>${w ? esc(String(w.holder || '')) : ''}</em></div>
      <div class="ck-wrow"><span>Wallet</span><em>${w ? esc(walShort(w.network)) : ''}</em></div>
      <div class="ck-wrow"><span>Wallet Account</span><em>${w ? esc(walletDestDisplay(w)) : ''}</em></div>
    </div>
    <button id="witBindBtn" class="ck-bindbtn" type="button" onclick="openWalletSheet()">${gear}<span>Bind Wallet Card</span></button>`;
}
// The Withdraw page: an amount card (live "Withdraw <amount you receive>" button) and the wallet card.
function paintWithdrawSheet(s){
  const balance = (STATE.account && STATE.account.walletBalance) || 0;
  const fee = withdrawalFeePct(s);
  $('sheetBody').innerHTML = `<div class="ck-wd">
    <div class="ck-card ck-wdcard">
      <div class="ck-wdlab">Amount</div>
      <label class="ck-amtbox ck-amtbox2"><b>${esc(cur())}</b><input id="witAmount" type="text" inputmode="numeric" maxlength="9" placeholder="Enter Amount" oninput="this.value=this.value.replace(/[\\s,]/g,'');syncWithdrawReceiveAmt()" autocomplete="off"></label>
      <div class="ck-balrow ck-balrow2"><span>Balance：</span><b>${esc(cur())}</b><i id="witBalance">${esc(numGroup(0, true))}</i></div>
      <div class="ck-feebox">
        <h4>Fee: ${fee}%</h4>
        ${weekendFeeSet(s) ? `<p class="ck-wkfee">Weekend fee (Saturday and Sunday): ${esc(Number(s.weekendFeePct))}%</p>` : ''}
        <p>Withdrawals are processed within 30 minutes to 24 hours; you will receive <b>${esc(cur())}</b> <span id="witReceive">0</span>.</p>
        <p id="witUsdt" class="ck-usdtnote" style="display:none"></p>
      </div>
      <div class="ck-slide${_withdrawSubmitting ? ' ld' : ''}" id="witSlide" data-go="submitWithdraw"><button class="ck-pay" id="witSubmitBtn" type="button" tabindex="-1" ${_withdrawSubmitting ? 'disabled' : ''}>Slide to withdraw 0</button><span class="ck-fill" id="witFill"></span><span class="ck-hint" aria-hidden="true"><svg viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3l7 7-7 7"/></svg><svg viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3l7 7-7 7"/></svg><svg viewBox="0 0 12 20" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3l7 7-7 7"/></svg></span><span class="ck-knob" id="witKnob" role="button" tabindex="0" aria-label="Slide to withdraw, or press Enter"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l6 6-6 6"/><path d="M12.5 6l6 6-6 6" opacity=".55"/></svg></span></div>
    </div>
    <div class="ck-card ck-wdcard2" id="witWalletBlock">${witWalletBlockHtml(s)}</div>
    <div class="ck-notes ck-wnotes">
      <p>Minimum withdrawal: ${esc(ckMoney(s.minWithdraw || 0))}</p>
      <p>Withdrawal time: ${esc(withdrawTimeText(s))}</p>
      <p>Once the withdrawal is complete, please share a screenshot of the successful transaction on your social media</p>
      <p class="r">Please do not disclose your app password to anyone</p>
    </div>
  </div>`;
}
// "07:00am-17:00pm", from the withdrawal hours the admin set; "24 hours" when no window is set.
function withdrawTimeText(s){
  if (!(s && s.withdrawWindowEnabled && s.withdrawOpenFrom && s.withdrawOpenTo)) return '24 hours';
  const ap = t => t + (Number(String(t).split(':')[0]) >= 12 ? 'pm' : 'am');
  return ap(s.withdrawOpenFrom) + '-' + ap(s.withdrawOpenTo);
}
// The weekend fee is set (not blank) in Admin -> Settings.
function weekendFeeSet(s){ const w = s && s.weekendFeePct; return w !== null && w !== undefined && w !== '' && Number.isFinite(Number(w)); }
// Saturday or Sunday on the member's own country's clock (the same day the server uses to pick the fee).
function isWeekendNow(){ const d = new Date(Date.now() + tzOffMs()).getUTCDay(); return d === 0 || d === 6; }
function withdrawalFeePct(s){
  if (weekendFeeSet(s) && isWeekendNow()) return Math.max(0, Math.min(100, Number(s.weekendFeePct)));
  const value = Number(s && s.withdrawFeePct);
  return s && s.withdrawFeePct != null && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 15;
}
window.syncWithdrawReceiveAmt = function(){
  const amount = parseMoneyInput(($('witAmount') || {}).value);
  const got = amount > 0 ? amount - Math.round(amount * withdrawalFeePct(STATE.settings || {}) / 100) : 0;
  const btn = $('witSubmitBtn');
  if (btn && !btn.disabled) ckTween(btn, got, v => 'Slide to withdraw ' + numGroup(Math.round(v), false), ckBalanceMs());
  const rc = $('witReceive'); if (rc) rc.textContent = ckNum(got);
  witUsdtNote(got);
};
// A payout to a USDT wallet is paid in USDT at the owner's rate (rounded down to the cent).
function witUsdtOf(got){ const rate = Number((STATE.settings || {}).usdtRate) || 0; return rate > 0 ? Math.floor(got / rate * 100) / 100 : 0; }
function witUsdtNote(got){
  const el = $('witUsdt'); if (!el) return;
  const w = witSelectedWallet(), on = !!w && isCryptoNetwork(w.network);
  el.style.display = on ? '' : 'none';
  if (!on) return;
  const rate = Number((STATE.settings || {}).usdtRate) || 0;
  el.textContent = rate > 0 ? ('Paid in USDT to your ' + (w.network === 'USDT BEP20' ? 'BEP20' : 'TRC20') + ' wallet: ' + (got > 0 ? witUsdtOf(got) : 0) + ' USDT (1 USDT = ' + cur() + ' ' + numGroup(rate, false) + ').') : 'USDT withdrawals are not available right now.';
}
// Transaction Statement (openBalanceRecordSheet()) is cache-first: it paints from
// whatever STATE.transactions already holds, and per Round 55's own fix,
// deliberately does NOT repaint once its own background refetch lands (that
// was to stop a sheet that's already open from silently reloading itself
// mid-view). The side effect nobody had hit until now: nothing ever
// refreshed STATE.transactions the moment a NEW ledger row was actually
// created server-side (withdraw/deposit both write one immediately, see
// server.js's own /withdraw/request and /deposit/marzpay) -- so opening
// Records right after submitting a withdrawal painted the STALE cached
// list, missing the just-created "Processing" row entirely, and even a
// second open could still miss it depending on exactly when the FIRST
// open's own background refetch happened to land. Owner: "a pending
// withdrawal order is not created... l want it to be created" -- it WAS
// being created server-side the whole time, the client just never told
// itself to look again. Same "refresh the relevant STATE slice right after
// a successful money action" pattern submitCheckin() already uses for
// STATE.account.
async function refreshTransactionsCache(){
  const r = await api('/transactions');
  if (r.status === 'success') { STATE.transactions = r.transactions; STATE.transactionsTruncated = !!r.truncated; }
}
var _withdrawSubmitting = false;
window.submitWithdraw = async function(){
  const submitBtn = $('witSubmitBtn');
  if (!submitBtn || submitBtn.disabled || _withdrawSubmitting || !$('witAmount')) return;
  const amount = parseMoneyInput($('witAmount').value);
  // Whichever saved wallet is currently selected on screen -- may be one of
  // several now that PersonalCare allows saving more than one (see
  // witSelectedWallet()'s own comment).
  const acct = witSelectedWallet();
  if (!amount || amount <= 0) return notify('Please enter the Withdraw amount');
  // Mirrors the server's rule so the member is told BEFORE a round trip.
  // The server checks it again -- this is a courtesy, not the enforcement.
  const wMult = Math.max(0, Math.floor(Number((STATE.settings || {}).withdrawMultiple) || 0));
  const wMin = Number((STATE.settings || {}).minWithdraw) || 0;
  // The minimum is checked first, as the server does, so the suggestions below can never be amounts under it.
  if (wMin > 0 && amount < wMin) return notify(`Minimum withdraw is ${fmtUGX(wMin)}.`);
  if (wMult > 0 && !STATE.fx && amount % wMult !== 0) {
    const low = Math.floor(amount / wMult) * wMult, high = low + wMult;
    return notify(`Withdraw must be a multiple of ${fmtUGX(wMult)}. Try ${fmtUGX(low || high)} or ${fmtUGX(high)}.`);
  }
  // Owner: "I want a notify to appear when one tries to press confirm
  // cashout but when he hasn't saved a bank." Confirm Cash Out used to be a
  // plain HTML `disabled` button whenever there was no wallet -- a disabled
  // button swallows a tap with zero feedback, so the member saw nothing at
  // all. It's tappable unconditionally now (see paintWithdrawSheet()); this
  // check is what actually tells them why nothing happened.
  if (!acct) return notify('Please add a payout wallet before withdrawing.');
  // Same courtesy for the hours: told here so the member is not asked to
  // wait on a request the server will refuse anyway.
  const win = withdrawWindow(STATE.settings || {});
  if (win.enabled && !win.open && !(STATE.account && STATE.account.withdrawAnytime))
    return notify(`Withdraw is open from ${win.from} to ${win.to}. Please come back then.`);
  _withdrawSubmitting = true;
  if (submitBtn._raf) { cancelAnimationFrame(submitBtn._raf); submitBtn._raf = 0; }   // a count-up still running would overwrite "Submitting…" with a partial amount
  submitBtn.disabled = true; submitBtn.textContent = 'Submitting…';
  { const sl = submitBtn.closest && submitBtn.closest('.ck-slide'); if (sl) sl.classList.add('ld'); }
  let r;
  try { r = await post('/withdraw/request', { amount, network: acct.network, phone: acct.phone }); }
  finally {
    _withdrawSubmitting = false;
    { const sl = submitBtn.closest && submitBtn.closest('.ck-slide'); if (sl) { sl.classList.remove('ld'); slideReset(sl); } }
    submitBtn.disabled = false; submitBtn.textContent = 'Slide to withdraw ' + numGroup(amount - Math.round(amount * withdrawalFeePct(STATE.settings || {}) / 100), false);
    // A background /bank/list landing mid-request can have repainted the
    // wallet block (see openWithdrawSheet()) and left a DIFFERENT button
    // element in the DOM -- disabled state is only ever about an in-flight
    // request now, not wallet presence, so the new one is simply enabled.
    const current = $('witSubmitBtn');
    if (current && current !== submitBtn) { current.disabled = false; const cs = current.closest && current.closest('.ck-slide'); if (cs) cs.classList.remove('ld'); }
  }
  if (r.stale) return;
  if (r.status !== 'success') return notify(r.message || 'Could not request withdrawal.');
  // Owner: "why when l withdrawal the value still remains???"
  // Because nothing here refreshed it. The SERVER debits immediately --
  // /withdraw/request does walletBalance: increment(-amt) before it answers --
  // so the money really had left, but STATE.account still held the figure from
  // before the request and every screen kept painting it. Subtract it here so
  // the balance drops the moment the sheet closes, then let the live /account
  // fetch below confirm it.
  if (STATE.account) {
    STATE.account.walletBalance = Math.max(0, (Number(STATE.account.walletBalance) || 0) - amount);
  }
  // Owner: "l nolonger need that ugly old notify that cash out processing ...
  // our card notifies, with the warning sign, so it can say other words and
  // show amount to be received after the charges plus okay button."
  // `net` comes from the server, which is the authority on the fee it actually
  // charged; the client-side sum is the fallback for a backend that has not
  // redeployed yet.
  const pct = withdrawalFeePct(STATE.settings || {});
  const net = Number.isFinite(Number(r.net)) && r.net !== null
    ? Number(r.net) : amount - Math.round(amount * pct / 100);
  // Owner: "when one requests withdrawal then he is forwarded to records of
  // withdrawals to see his processing withdrawal."
  // On OK, not before: the card carries the amount they will actually receive,
  // and yanking the screen out from under it while they are still reading is
  // how that number gets missed.
  notify(r.usdt ? `Withdraw of ${fmtUGXCents(amount)} is processing. You will receive ${r.usdtAmount} USDT after the ${pct}% charge.`
    : `Withdraw of ${fmtUGXCents(amount)} is processing. You will receive `
    + `${fmtUGXCents(net)} after the ${pct}% charge.`,
    () => openBalanceRecordSheet('withdraw'));
  if (_openSheetTitle === 'Withdraw' && $('witSubmitBtn') === submitBtn) closeSheet({ fromAction: true });
  refreshAfterWithdraw();
};
// The catch-up after a withdrawal, off the path between the server saying yes and
// the member being told. Not awaited: the balance above is already correct, and
// nothing on the dialog depends on either of these landing.
async function refreshAfterWithdraw(){
  try {
    const acc = await api('/account');
    if (acc.status === 'success') STATE.account = acc.account;
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    if (STATE.page === 'account') paintAccount();
  } catch (_) { /* the figure on screen is already the post-debit one */ }
}

// Owner: "investment confirmation dialog should be removed completely."
// Buy Now now purchases straight away. The card the button sits on is the
// only place the price and payout are shown before the money moves, which is
// why productCardHtml() must keep showing both.
// The button is disabled while the request is in flight -- with no dialog in
// the way, a double tap would otherwise fire two purchases, and /invest/create
// has no client-side retry guard of its own.
var _buying = false;   // a purchase is with the server: Cancel then Buy again must not send a second one
window.openInvestConfirm = function(tierKey, btn){
  const p = (STATE.products||[]).find(x => x.key === tierKey);
  if (!p || (btn && btn.disabled) || _buying) return;
  const fig = planFigures(p);
  $('confirmSheet').innerHTML = `
    <h3>Prompt</h3>
    <p class="ck-prompt-msg">Are you sure you want to purchase this product?</p>
    <div class="ck-prompt-btns"><button type="button" class="ck-prompt-no" onclick="closeConfirm()">Cancel</button><button type="button" class="ck-prompt-ok" id="confirmActionBtn">Confirm</button></div>`;
  $('confirmSheet').classList.add('ck-prompt');
  const actionBtn = $('confirmActionBtn');
  // A double tap on BUY NOW lands its second tap where this button appears: it is dead for the first 600 ms so nothing is bought unseen.
  actionBtn.disabled = true;
  setTimeout(() => { if (actionBtn.isConnected && actionBtn.textContent === 'Confirm') actionBtn.disabled = false; }, 600);
  actionBtn.onclick = async () => {
    if (actionBtn.disabled) return;
    actionBtn.disabled = true; actionBtn.textContent = '…';
    // The loading box is the real wait for the server's answer (its own check of the product, the price and the balance).
    let result;
    ckLoadBegin(); _buying = true;
    try { result = await api('/invest/create', { method:'POST', body:JSON.stringify({ tierKey, expectedPrice: Number(p.price) || 0 }) }); }
    finally { ckLoadEnd(); _buying = false; }
    if (result.stale) return;   // the session ended meanwhile: the Login screen is showing, nothing to say
    if (result.status === 'error' && result.code === 'PRICE_CHANGED') { try { refreshCatalogNow(); } catch (_) {} }
    if (result.status !== 'success') {
      actionBtn.disabled = false; actionBtn.textContent = 'Confirm';
      const short = result.code === 'INSUFFICIENT_BALANCE' || /^Need .*, have /.test(String(result.message || ''));
      if (short) {
        closeConfirm();
        notify('Insufficient balance, redirecting to deposit...', () => openDepositSheet());
        setTimeout(() => { if (_notifyOnClose) closeNotify(); }, 1800);
        return;
      }
      // A task product (Daily wage) is never bought: the server answers sold out, and the dialog closes with that notice.
      if (result.code === 'SOLD_OUT') closeConfirm();
      notify(result.message || 'Could not complete investment');
      return;
    }
    closeConfirm();
    _wheelAt = 0;   // a Locking purchase may have earned a spin
    showPage('home');
    ckSuccessToast('Success');
  };
  $('confirmBg').classList.add('show');
  lockBodyScroll(); dlgOpened();
};

// The Cancel button and backdrop both call this by name from inline markup.
// It must be a window property; a missing global here leaves confirmBg up and
// keeps the document's scroll lock active, which traps the member on screen.
window.closeConfirm = function(){
  $('confirmBg').classList.remove('show'); dlgClosed();
  // The card sinks away smoothly; its contents are cleared only once it is gone (and only if no new dialog has opened meanwhile).
  setTimeout(() => {
    if ($('confirmBg').classList.contains('show')) return;
    $('confirmSheet').innerHTML = '';
    $('confirmSheet').classList.remove('ck-prompt');
  }, 450);
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};

// ── PWA: install prompt + service worker auto-update ──
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window._installPrompt = e;
});
window.addEventListener('appinstalled', () => { window._installPrompt = null; });
// Owner, originally: "make when one taps download, it opens and middle
// there is a button download, and in background there is image uploaded
// from admin panel" -- built as its own full screen (openDownloadSheet(),
// with an admin-uploadable 'downloadbg' backdrop). Later reversed: "remove
// that stuff of download app background, here, one just taps on and it
// stimulates downloading, no going inside, so remove download app back
// image input." The Account row below now calls promptInstallApp()
// directly -- no screen in between -- and the 'downloadbg' image slot, its
// admin upload UI, and this function are gone, not just unlinked.
window.promptInstallApp = async function(){
  if (!window._installPrompt) { notify('Already installed, or your browser doesn\'t support installing ' + brandName() + '.'); return; }
  const ev = window._installPrompt; window._installPrompt = null;   // taken at once: a second tap while the browser's sheet is open must not call prompt() again
  try { ev.prompt(); await ev.userChoice.catch(() => null); } catch (_) {}
};
// (There is no "Download ... go to the browser to check and install it" dialog after the install is accepted: the owner had it removed.)
// Owner: "remove double loading of startup loader or system it's self it
// can loading the again it reloads automatically without touching it so
// remove it, the system should launch once per user's request." This app
// ships a new build almost every round (sw.js's own cache version bumps
// nearly every commit) -- checkForUpdate() below runs hourly AND on every
// tab focus/visibility change, so a member who simply switches back to
// this tab after using another app for a few minutes was very likely to
// have a new service worker already waiting, take control
// (controllerchange), and get bounced straight back to the loading
// screen via an UNPROMPTED location.reload() -- exactly "reloads
// automatically without touching it." Genuine auto-update behavior, not
// a bug in the sense of doing the wrong thing, but the owner explicitly
// doesn't want the app ever reloading itself outside of the member's own
// action of launching it. Fixed by dropping the forced reload entirely --
// the new service worker still activates and takes over in the
// background exactly as before (clients.claim() is unchanged, sw.js
// itself untouched), so the NEXT genuine launch (closing and reopening
// the app, or a manual browser refresh) already serves the fresh shell
// via sw.js's own network-first navigation strategy, with zero silent
// interruption of whatever the member is doing right now.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then((reg) => {
      // register() normally resolves WITH a registration, but it can resolve
      // with nothing where service workers are blocked by policy or by the
      // browser. Unguarded, the first visibilitychange after that threw
      // "Cannot read properties of undefined (reading 'update')" -- harmless
      // to the member, but a real uncaught error on every return to the app.
      if (!reg) return;
      const checkForUpdate = () => reg.update().catch(() => {});
      setInterval(checkForUpdate, 60 * 60 * 1000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate(); });
      window.addEventListener('focus', checkForUpdate);
    }).catch(() => {});
  });
}

// ── MOVING THIS SESSION ONTO A DIFFERENT ADDRESS ──
// ── START ──
captureReferralFromUrl();
// Asked alongside boot() rather than before it: one extra round trip in
// front of the loading screen would slow down every single arrival to buy a
// decision that, most of the time, is "stay where you are". If the answer is
// "move", the page navigates and whatever boot() had started is discarded
// with it.
// The dialling-code chips are static "+256" in the markup; a returning
// device already knows its region from localStorage (restoreRegion above),
// so paint them from it before the first network reply lands rather than
// showing Uganda's code to a Kenyan for a beat.
paintRegionChrome();
// Same reasoning for the language: the country's allowed list came back with
// the region and was cached with it, so a returning device opens straight
// into the language it was left in instead of showing English until
// /public/settings lands. The observer is started first so anything the boot
// path renders is translated as it appears, not after a visible flash.
startI18nObserver();
applyRegionLanguages();
var _bootPromise = boot();

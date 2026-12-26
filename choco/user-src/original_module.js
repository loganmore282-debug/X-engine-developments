// Choco backend, on the same Hostinger VPS as this frontend (pm2, port 3000
// behind nginx). api./app. are still different subdomains -- different
// browser origins -- so this host must stay in server.js's CORS allowlist.
var API_BASE = 'https://api.choco.example.com';



// Every money amount elsewhere is always a whole shilling -- only a
// gift-code reward can ever carry cents (Round 137's randomized rewards,
// e.g. 123.39), so this used to Math.round() them away entirely before
// display. Now only shows decimals on a value that actually has them --
// everything else (deposits, withdrawals, prices, cashback) keeps its old,
// clean whole-number look with no changes needed at any call site.
// ── REGION (which country this app is running as) ──
//
// Owner: "l wanted other subdomain to fetch other country code and
// currency, ie fgdr.choco-platform.com in ugx, and country code changeable
// to other country or created, and another can be sfhd.choco-platform in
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
// The two countries Choco runs in. The SERVER owns the real rules (it sends the same fields back on /public/settings and /account);
// this table is what the very first paint uses before the network answers, and what the country picker lists.
var REGION_TABLE = {
  ug: { key: 'ug', name: 'Uganda', currency: 'UGX', dialCode: '256', localLength: 9, prefixes: ['7'], utcOffsetMin: 180, isDefault: false, languages: ['en'], defaultLang: 'en', usesBareLocal: false, payoutProviders: ['MTN Mobile Money', 'Airtel Money'] },
  ci: { key: 'ci', name: "Côte d'Ivoire", currency: 'XOF', dialCode: '225', localLength: 10, prefixes: ['01','05','07'], utcOffsetMin: 0, isDefault: true, languages: ['fr'], defaultLang: 'fr', usesBareLocal: true, payoutProviders: ['Wave'] },
};
var REGION_KEYS = ['ug', 'ci'];
// Which country a device opens in: the one it used last, else the one its clock and language point to, else Côte d'Ivoire (the founding country).
function guessRegionKey(){
  try { const k = String(localStorage.getItem('choco_region') || ''); if (REGION_TABLE[k]) return k; } catch (_) {}
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (_) {}
  if (tz === 'Africa/Kampala') return 'ug';
  if (tz === 'Africa/Abidjan') return 'ci';
  const lang = String((navigator.languages && navigator.languages[0]) || navigator.language || '').toLowerCase();
  if (lang.indexOf('en') === 0) return 'ug';
  return 'ci';
}
var REGION = Object.assign({}, REGION_TABLE[guessRegionKey()]);
// What a member READS in front of an amount: FCFA (the region's currency code stays XOF underneath).
function cur(){ const c = String((REGION && REGION.currency) || 'XOF').toUpperCase(); return (c === 'XOF' || c === 'XAF') ? 'FCFA' : c; }
// Côte d'Ivoire numbers START WITH the 0 (01 / 05 / 07 + 8 digits), so the 0 is part of the
// number and is never stripped; a region whose prefixes do not start with 0 drops a typed 0.
function keepsLeadZero(){ const p = regionPrefixes(); return p.length > 0 && p.every(x => String(x).startsWith('0')); }
function regionName(){ const n = (REGION && REGION.name) || "Côte d'Ivoire"; return typeof t === 'function' ? t(n) : n; }
// "7XXXXXXXX" for Uganda -- the region's first allowed prefix padded out to
// its local length, used in the placeholders that show the shape to type.
function phoneHintBody(){
  const pfx = regionPrefixes();
  const lead = pfx.length ? pfx[0] : '';
  return lead + 'X'.repeat(Math.max(0, localLen() - lead.length));
}
function dial(){ return (REGION && REGION.dialCode) || '225'; }
function dialPlus(){ return '+' + dial(); }
function localLen(){ return Number(REGION && REGION.localLength) || 9; }
function regionPrefixes(){ return (REGION && Array.isArray(REGION.prefixes) ? REGION.prefixes.filter(Boolean) : []); }
// Applied from whichever response carried a region block. Only the fields
// the server actually sent are taken, so a server that is one deploy behind
// (no region in its replies at all) leaves Uganda's defaults standing
// instead of blanking the currency.
function applyRegion(r){
  // A region block from the server (same fields as the table) refines the built-in one; it only ever names one of OUR two countries.
  if (r && r.key && REGION_TABLE[r.key]) {
    const next = Object.assign({}, REGION_TABLE[r.key], r);
    const changed = REGION.key !== r.key;
    REGION = next;
    if (changed) { try { localStorage.setItem('choco_region', REGION.key); } catch (_) {} }
  }
  paintRegionChrome();
  applyRegionLanguages();
}
// The person picks a country (sign-up / login pages), or typing a number reveals it. The account's own country is read from the
// server once signed in and wins for good (applyRegion(r.region) in enterApp).
function setRegion(key, opts){
  opts = opts || {};
  if (!REGION_TABLE[key] || (REGION && REGION.key === key)) { if (REGION_TABLE[key]) paintRegionChrome(); return false; }
  if (STATE && STATE.user && !opts.force) return false; // a signed-in member never changes country
  REGION = Object.assign({}, REGION_TABLE[key]);
  try { localStorage.setItem('choco_region', key); } catch (_) {}
  // Everything typed in the other country's shape no longer fits.
  // A number that belongs to the OTHER country is cleared (otherwise it would flip the country straight back); one that fits is tidied.
  for (const id of ['loginPhone', 'regPhone']) { const el = document.getElementById(id); if (!el || !el.value) continue; const dk = detectRegionFromTyped(el.value); if (dk && dk !== key) el.value = ''; else sanitizePhoneInput(el); }
  applyRegion();
  if (!opts.silent) reloadRegionPublicData();
  return true;
}
// The public pages (settings, products, banner) are per country; re-fetch them when the country changes while signed out.
var _regionReloadSeq = 0;
async function reloadRegionPublicData(){
  const seq = ++_regionReloadSeq;
  try {
    artLoadCached(); artApplyStatic();
    const [s, p, b] = await Promise.all([api('/public/settings'), api('/public/products'), api('/public/banner'), loadArt(true).catch(() => false)]);
    if (seq !== _regionReloadSeq) return;
    if (s && s.status === 'success') { STATE.settings = s.settings || {}; if (STATE.settings.region) applyRegion(STATE.settings.region); applyBrandName(); }
    STATE.products = p && p.status === 'success' ? p.products : [];
    STATE.homeBanner = (b && b.status === 'success' && b.image) ? b.image : null;
    try { updateReferralFieldHint(); applyOtpVerificationUi(); } catch (_) {}
  } catch (_) {}
}
// Which country does what was typed belong to? Only when it is unambiguous: a full international number, a 7xxxxxxxx number
// (Uganda numbers have no leading 0; Côte d'Ivoire numbers always do), or a 01 / 05 start (Uganda has no such mobile blocks).
function detectRegionFromTyped(raw){
  const typed = String(raw || ''), d = typed.replace(/\D/g, '');
  if (!d || /[a-z]/i.test(typed)) return null;   // a letter: it is a username
  if (typed.trim().charAt(0) === '+' || d.length > 10) {
    if (d.indexOf('256') === 0) return 'ug';
    if (d.indexOf('225') === 0) return 'ci';
  }
  if (d.charAt(0) === '7') return 'ug';
  if (d.charAt(0) === '0' && (d.charAt(1) === '1' || d.charAt(1) === '5')) return 'ci';
  return null;
}
// The flags are the design's own artwork (art/flag-ug.svg, art/flag-ci.svg): no emoji.
function flagSvg(key){ return '<img class="flag" src="art/flag-' + (key === 'ug' ? 'ug' : 'ci') + '.svg" alt="" width="24" height="16">'; }
function closeCountryPicker(){ if (typeof uiCloseSheets === 'function') uiCloseSheets(); }
function regionLabel(k){ return k === 'ci' ? (LANG === 'fr' || REGION.defaultLang === 'fr' ? "Côte d'Ivoire" : 'Ivory Coast') : 'Uganda'; }
window.openCountryPicker = function(anchor){
  const items = REGION_KEYS.map(k => { const r = REGION_TABLE[k]; return '<button type="button" class="it' + (k === REGION.key ? ' on' : '') + '" role="option" data-country="' + k + '" aria-selected="' + (k === REGION.key) + '">' + flagSvg(k) + '<b data-no-i18n>' + esc(regionLabel(k)) + '</b><span data-no-i18n>+' + esc(r.dialCode) + '</span></button>'; }).join('');
  const el = uiSheet('<h3>Select country</h3><label class="input" style="margin-top:12px">' + uiIc('search') + '<input type="search" id="countrySearch" placeholder="Search country or code" autocomplete="off"></label><div class="sheet-list" role="listbox">' + items + '</div>', { id: 'countryPicker' });
  el.setAttribute('data-region-picker', '');
  const q = el.querySelector('#countrySearch');
  q.addEventListener('input', () => { const v = q.value.trim().toLowerCase().replace(/^\+/, ''); el.querySelectorAll('[data-country]').forEach(b => { const k = b.getAttribute('data-country'), r = REGION_TABLE[k]; const hay = (regionLabel(k) + ' ' + r.name + ' ' + r.dialCode).toLowerCase(); b.style.display = !v || hay.indexOf(v) >= 0 ? '' : 'none'; }); });
  el.addEventListener('click', ev => { const b = ev.target.closest && ev.target.closest('[data-country]'); if (!b) return; setRegion(b.getAttribute('data-country')); closeCountryPicker(); });
};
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
    const d = dialPlus();
    for (const id of ['loginDial', 'regDial', 'forgotDial']) { const el = $(id); if (el) { el.innerHTML = flagSvg(REGION.key) + '<span>' + esc(d) + '</span>' + uiIc('chevron-down'); el.setAttribute('data-no-i18n', ''); el.setAttribute('aria-label', regionName() + ' ' + d); } }
    document.documentElement.setAttribute('lang', REGION.defaultLang || 'en');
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
// AMHARIC (am) IS NOW THE SEVENTH COLUMN (owner: "turn back language English
// and Amharic" for Ethiopia). It needs an Ethiopic font: index.html loads Noto
// Sans Ethiopic from Google Fonts and the body font stack falls back to the
// phone's own Ethiopic font (Nyala / Noto), so it does not arrive as boxes.
// Arabic is still not added (it needs a right-to-left layout pass).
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
  { code: 'am',  name: 'Amharic',     native: '\u12a0\u121b\u122d\u129b' },
];
var LANG_CODES = LANGS.map(l => l.code);
var LANG = REGION.defaultLang || 'en';
// What this country allows, from the region. Until the region lands it is
// English alone -- one option is not a choice, so the button stays hidden
// rather than flashing a list that is about to change.
var LANG_ALLOWED = [REGION.defaultLang || 'en'];

// ── THE TABLE ──
// One row per English string: [english, lg, sw, fr, rw, nyn, am].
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
  ["Checked in today · come back tomorrow", '', '', "Pointage fait aujourd'hui · revenez demain", '', '', ''],
  ["Deposits are paused", '', '', "Les dépôts sont suspendus", '', '', ''],
  ["Recharges are not available right now. Please try again later.", '', '', "Les recharges ne sont pas disponibles pour le moment. Réessayez plus tard.", '', '', ''],
  ["New rewards are added regularly.", '', '', "De nouvelles récompenses sont ajoutées régulièrement.", '', '', ''],
  ["Our team replies every day.", '', '', "Notre équipe répond tous les jours.", '', '', ''],
  ["This salary is switched off right now.", '', '', "Ce salaire est désactivé pour le moment.", '', '', ''],
  ["Weekly Salary is not available", '', '', "Le salaire hebdomadaire n'est pas disponible", '', '', ''],
  ["Monthly Salary is not available", '', '', "Le salaire mensuel n'est pas disponible", '', '', ''],
  ["Annual Salary is not available", '', '', "Le salaire annuel n'est pas disponible", '', '', ''],
  ["Not set yet", '', '', "Pas encore défini", '', '', ''],
  ["Not added yet", '', '', "Pas encore ajouté", '', '', ''],
  ["You can earn daily income through investments via the app, and also earn daily wages by sharing your referral link with friends and family.", '', '', "Vous pouvez gagner un revenu quotidien grâce aux investissements via l'application, et aussi gagner des salaires quotidiens en partageant votre lien de parrainage avec vos amis et votre famille.", '', '', ''],
  // [english, lg, sw, fr, rw, nyn] -- an EMPTY cell means "not translated yet" and
  // falls back to English at runtime. Regenerated by apply-translations.py;
  // hand edits are kept, since a blank in an answer never overwrites a filled cell.
  ['Home', 'Awaka', 'Nyumbani', 'Accueil', 'Ahabanza', 'Omuka', 'መነሻ'],
  ['Products', 'Ebyamaguzi', 'Bidhaa', 'Produits', 'Ibicuruzwa', 'Ebyamaguzi', 'ምርቶች'],
  ['My Products', 'Ebyange', 'Bidhaa Zangu', 'Mes Produits', 'Ibyanjye', 'Ebyangye', 'የእኔ ምርቶች'],
  ['Referral', 'Okuyita', 'Mwaliko', 'Parrainage', 'Gutumira', 'Okweta', 'ግብዣ'],
  ['Team', 'Ekibiina', 'Timu', '\u00c9quipe', 'Itsinda', 'Ekibiina', 'ቡድን'],
  ['Account', 'Akawunti', 'Akaunti', 'Compte', 'Konti', 'Akaunti', 'መለያ'],
  ['Deposit', 'Teeka Ssente', 'Weka Pesa', 'D\u00e9p\u00f4t', 'Kubitsa', 'Ta Sente', 'ገንዘብ አስገባ'],
  ['Withdraw', 'Ggyamu Ssente', 'Toa Pesa', 'Retrait', 'Kubikuza', 'Ihamu Sente', 'ገንዘብ አውጣ'],
  ['LOGIN', 'YINGIRA', 'INGIA', 'CONNEXION', 'INJIRA', 'TAAHA', 'ግባ'],
  ['SIGN UP', 'WEEWANDIISE', 'JISAJILI', 'S\'INSCRIRE', 'IYANDIKISHE', 'YEEWANDIISE', 'ተመዝገብ'],
  ['Log In', 'Yingira', 'Ingia', 'Connexion', 'Injira', 'Taaha', 'ግባ'],
  ['Sign Up', 'Weewandiise', 'Jisajili', 'S\'inscrire', 'Iyandikishe', 'Yeewandiise', 'ተመዝገብ'],
  ['Log Out', 'Fuluma', 'Toka', 'D\u00e9connexion', 'Sohoka', 'Shohoka', 'ውጣ'],
  ['Enter phone number', 'Wandiika ennamba ya ssimu', 'Weka namba ya simu', 'Entrez le num\u00e9ro de t\u00e9l\u00e9phone', 'Andika nimero ya telefone', 'Handiika enamba ya esimu', 'ስልክ ቁጥር ያስገቡ'],
  ['Enter password', 'Wandiika ekisumuluzo', 'Weka nenosiri', 'Entrez le mot de passe', 'Andika ijambobanga', 'Handiika ekisumuruzo', 'የይለፍ ቃል ያስገቡ'],
  ['Remember me', 'Onjjukire', 'Nikumbuke', 'Se souvenir de moi', 'Unyibuke', 'Onyijuke', 'አስታውሰኝ'],
  ['Referral code', 'Koodi y\'Okuyita', 'Msimbo wa mwaliko', 'Code de parrainage', 'Kode yo gutumira', 'Koodi y\'Okweta', 'የግብዣ ኮድ'],
  ['Logging in\u2026', 'Oyingira\u2026', 'Inaingia\u2026', 'Connexion en cours\u2026', 'Urimo kwinjira\u2026', 'Nootaaha\u2026', 'በመግባት ላይ…'],
  ['Creating your account\u2026', 'Tukolawo akawunti yo\u2026', 'Inatengeneza akaunti yako\u2026', 'Cr\u00e9ation de votre compte\u2026', 'Turimo gushyiraho konti yawe\u2026', 'Nitukora akaunti yaawe\u2026', 'መለያዎን በመፍጠር ላይ…'],
  ['Wallet', 'Ensawo', 'Pochi', 'Portefeuille', 'Umufuka', 'Ensaho', 'የገንዘብ ቦርሳ'],
  ['Messages', 'Obubaka', 'Ujumbe', '=', 'Ubutumwa', 'Obutumwa', 'መልዕክቶች'],
  ['Transaction Statement', 'Ebiwandiiko bya Ssente', 'Rekodi ya Salio', 'Historique du solde', 'Amateka y\'amafaranga', 'Ebihandiiko bya Sente', 'የግብይት መግለጫ'],
  ['Rules and Regulations', '', '', 'Règles et conditions', '', '', 'ደንቦችና መመሪያዎች'],
  ['Login successful ✓', '', '', 'Connexion réussie ✓', '', '', 'መግባት ተሳክቷል ✓'],
  ['Login Password', 'Ekisumuluzo ky\'Okuyingira', 'Nenosiri la Kuingia', 'Mot de passe de connexion', 'Ijambobanga ryo kwinjira', 'Ekisumuruzo ky\'Okutaaha', 'የመግቢያ የይለፍ ቃል'],
  ['Trade Password', 'Ekisumuluzo ky\'Okusuubula', 'Nenosiri la Malipo', 'Mot de passe de transaction', 'Ijambobanga ry\'ubucuruzi', 'Ekisumuruzo ky\'Okushuubura', 'የግብይት የይለፍ ቃል'],
  ['Download APP', 'Tikka APP', 'Pakua APP', 'T\u00e9l\u00e9charger l\'application', 'Kuramo APP', 'Tikka APP', 'መተግበሪያውን አውርድ'],
  ['Turntable', 'Enkyukakyuka', 'Gurudumu', 'La Roue', 'Uruziga', 'Ekizengurutsi', 'የዕድል መንኮራኩር'],
  ['Language', 'Olulimi', 'Lugha', 'Langue', 'Ururimi', 'Orurimi', 'ቋንቋ'],
  ['SETTINGS', 'ENTEEKATEEKA', 'MIPANGILIO', 'PARAM\u00c8TRES', 'IGENAMITERERE', 'ENTEEKATEEKA', 'ቅንብሮች'],
  ['Cancel', 'Sazaamu', 'Ghairi', 'Annuler', 'Hagarika', 'Sazamu', 'ሰርዝ'],
  ['Confirm', 'Kakasa', 'Thibitisha', 'Confirmer', 'Emeza', 'Hamya', 'አረጋግጥ'],
  ['Submit', 'Weereza', 'Wasilisha', 'Envoyer', 'Ohereza', 'Oherereza', 'ላክ'],
  ['Save', 'Tereka', 'Hifadhi', 'Enregistrer', 'Bika', 'Bika', 'አስቀምጥ'],
  ['Copy', 'Koppa', 'Nakili', 'Copier', 'Koporora', 'Koppa', 'ቅዳ'],
  ['Copied', 'Kikoppeddwa', 'Imenakiliwa', 'Copi\u00e9', 'Byakoporowe', 'Kikoppirwe', 'ተቀድቷል'],
  ['Amount', 'Omuwendo', 'Kiasi', 'Montant', 'Ingano', 'Omuhendo', 'መጠን'],
  ['Balance', 'Ebisigaddewo', 'Salio', 'Solde', 'Amafaranga asigaye', 'Esigaireho', 'ቀሪ ሂሳብ'],
  ['Buy Now', 'Gula Kati', 'Nunua Sasa', 'Acheter', 'Gura Ubu', 'Gura Hati', 'አሁን ግዛ'],
  ['Total Team', 'Ekibiina Kyonna', 'Timu Yote', '\u00c9quipe totale', 'Itsinda ryose', 'Ekibiina Kyona', 'ጠቅላላ ቡድን'],
  ['Commission Rate', 'Omuwendo gwa Kamisoni', 'Kiwango cha Kamisheni', 'Taux de commission', 'Igipimo cya komisiyo', 'Omuhendo gwa Kamisoni', 'የኮሚሽን መጠን'],
  ['Level 1', 'Omutendera 1', 'Ngazi 1', 'Niveau 1', 'Urwego 1', 'Omurengo 1', 'ደረጃ 1'],
  ['Level 2', 'Omutendera 2', 'Ngazi 2', 'Niveau 2', 'Urwego 2', 'Omurengo 2', 'ደረጃ 2'],
  ['Level 3', 'Omutendera 3', 'Ngazi 3', 'Niveau 3', 'Urwego 3', 'Omurengo 3', 'ደረጃ 3'],
  ['Purchase', 'Okugula', 'Manunuzi', 'Achat', 'Kugura', 'Okugura', 'ግዢ'],
  ['Total Purchase', 'Byonna By\'ogudde', 'Jumla ya Manunuzi', 'Achat total', 'Byose waguze', 'Byona Ebi Ogwire', 'ጠቅላላ ግዢ'],
  ['No members at this level yet.', 'Tewali bantu ku mutendera guno.', 'Bado hakuna wanachama katika ngazi hii.', 'Aucun membre \u00e0 ce niveau pour l\'instant.', 'Nta banyamuryango bari kuri uru rwego.', 'Tihariho bantu aha murengo ogu.', 'በዚህ ደረጃ እስካሁን አባላት የሉም።'],
  ['Ongoing', 'Kigenda mu maaso', 'Inaendelea', 'En cours', 'Birakomeza', 'Nikigyenda omu maisho', 'በሂደት ላይ'],
  ['Matured', 'Kituukiridde', 'Imekamilika', 'Arriv\u00e9 \u00e0 terme', 'Byarangiye', 'Kihikire', 'የደረሱ'],
  ['All', 'Byonna', 'Zote', 'Tout', 'Byose', 'Byona', 'ሁሉም'],
  ['Select Amount', 'Londa Omuwendo', 'Chagua Kiasi', 'Choisissez le montant', 'Hitamo ingano', 'Toorana Omuhendo', 'መጠን ይምረጡ'],
  ['Payment Phone', 'Essimu y\'Okusasula', 'Simu ya Malipo', 'T\u00e9l\u00e9phone de paiement', 'Telefone yo kwishyura', 'Esimu y\'Okushashura', 'የክፍያ ስልክ'],
  ['Confirm Deposit', 'Kakasa Okuteeka Ssente', 'Thibitisha Kuweka Pesa', 'Confirmer le d\u00e9p\u00f4t', 'Emeza kubitsa', 'Hamya Okuta Sente', 'ገቢውን አረጋግጥ'],
  ['Network error. Try again.', 'Yintaneeti erina ekizibu. Ddamu ogezeeko.', 'Hitilafu ya mtandao. Jaribu tena.', 'Erreur de r\u00e9seau. R\u00e9essayez.', 'Ikibazo cy\'umurongo. Ongera ugerageze.', 'Enetiweki eine ekizibu. Ogarukyemu.', 'የኔትወርክ ስህተት። እንደገና ይሞክሩ።'],
  ['About', 'Ebikwata ku', 'Kuhusu', '\u00c0 propos', 'Ibyerekeye', 'Ebirikukwata aha', 'ስለ እኛ'],
  ['Account:', 'Akawunti:', 'Akaunti:', 'Compte :', 'Konti:', 'Akaunti:', 'መለያ፡'],
  ['Back', 'Ddayo', 'Rudi', 'Retour', 'Subira inyuma', 'Garuka', 'ተመለስ'],
  ['Channel', 'Ekitundu', 'Chaneli', 'Canal', 'Umuyoboro', 'Ekitundu', 'ቻናል'],
  ['Click', 'Nyiga', 'Bonyeza', 'Cliquez', 'Kanda', 'Kanda', 'ጠቅ ያድርጉ'],
  ['Close', 'Ggalawo', 'Funga', 'Fermer', 'Funga', 'Kinga', 'ዝጋ'],
  ['COLLECT', 'TWALA', 'CHUKUA', 'R\u00c9CUP\u00c9RER', 'FATA', 'TWARA', 'ተቀበል'],
  ['Congratulations!', 'Tukusanyukidde!', 'Hongera!', 'F\u00e9licitations !', 'Turagushimira!', 'Tukushemereirwe!', 'እንኳን ደስ አለዎት!'],
  ['Daily', 'Buli lunaku', 'Kila siku', 'Quotidien', 'Buri munsi', 'Buri izooba', 'ዕለታዊ'],
  ['Days', 'Ennaku', 'Siku', 'Jours', 'Iminsi', 'Ebiro', 'ቀናት'],
  ['Download', 'Tikka', 'Pakua', 'T\u00e9l\u00e9charger', 'Kuramo', 'Tikka', 'አውርድ'],
  ['Earned', 'Ofunye', 'Umepata', 'Gagn\u00e9', 'Wabonye', 'Otungire', 'የተገኘ'],
  ['Loading', 'Kitegekebwa', 'Inapakia', 'Chargement', 'Birimo gupakirwa', 'Nikitegyekwa', 'በመጫን ላይ'],
  ['Loading...', 'Kitegekebwa...', 'Inapakia...', 'Chargement...', 'Birimo gupakirwa...', 'Nikitegyekwa...', 'በመጫን ላይ...'],
  ['Loading\u2026', 'Kitegekebwa\u2026', 'Inapakia\u2026', 'Chargement\u2026', 'Birimo gupakirwa\u2026', 'Nikitegyekwa\u2026', 'በመጫን ላይ…'],
  ['Price', 'Omuwendo', 'Bei', 'Prix', 'Igiciro', 'Omuhendo', 'ዋጋ'],
  ['Recharge', 'Teeka Ssente', 'Weka Pesa', '=', 'Kubitsa', 'Ta Sente', 'ሂሳብ መሙላት'],
  ['Refresh', 'Ddamu ogezeeko', 'Onyesha upya', 'Actualiser', 'Vugurura', 'Garukamu', 'አድስ'],
  // Whole sentences that inline markup used to break into pieces. The block
  // pass keys on the flattened text, so these are written exactly as they
  // read on screen with the <b> taken out.
  ['Click "Refresh" to check if it is successful', 'Nyiga "Ddamu ogezeeko" okukebera oba kiwedde bulungi', 'Bonyeza "Onyesha upya" ili kuangalia kama imefanikiwa', 'Cliquez sur "Actualiser" pour vérifier si le paiement a abouti', 'Kanda "Vugurura" kugira ngo urebe ko byagenze neza', 'Kanda "Garukamu" kureeba yaaba ehikire gurungi', 'ስኬታማ መሆኑን ለማረጋገጥ "አድስ" ን ጠቅ ያድርጉ'],
  ['*Filling in the wrong payment SMS/transaction ID will result in payment loss.', '*Okuwandiika obubaka oba nnamba y\u2019entambula ekyamu kirireetera ssente okubula.', '*Kujaza SMS au kitambulisho cha muamala kisicho sahihi kutasababisha upotevu wa fedha.', '*Saisir un SMS ou un identifiant de transaction incorrect entra\u00eenera la perte du paiement.', '*Kwandika SMS cyangwa indangamuntu y\u2019ubwishyu itari yo bizatuma amafaranga abura.', '*Okuhandiika obutumwa nari namba y\u2019okworeka ebitari byo nikireetera sente kuburaho.', '*የተሳሳተ የክፍያ ኤስኤምኤስ ወይም የግብይት መለያ ቁጥር ማስገባት የክፍያ መጥፋት ያስከትላል።'],
  ['Service', 'Obuyambi', 'Huduma', '=', 'Serivisi', 'Obuhwezi', 'አገልግሎት'],
  ['SPIN', 'ZUNGUSA', 'ZUNGUSHA', 'TOURNER', 'ZUNGUZA', 'ZENGURUTSA', 'አሽከርክር'],
  ['Total', 'Omugatte', 'Jumla', '=', 'Igiteranyo', 'Byona hamwe', 'ጠቅላላ'],
  ['TURNTABLE', 'ENKYUKAKYUKA', 'GURUDUMU', 'LA ROUE', 'URUZIGA', 'EKIZENGURUTSI', 'የዕድል መንኮራኩር'],
  ['User', 'Omukozesa', 'Mtumiaji', 'Utilisateur', 'Ukoresha', 'Omukozesa', 'ተጠቃሚ'],
  ['Verify', 'Kakasa', 'Hakiki', 'V\u00e9rifier', 'Genzura', 'Hamya', 'አረጋግጥ'],
  ['Welcome', 'Tukwaniriza', 'Karibu', 'Bienvenue', 'Murakaza neza', 'Mukaaze gye', 'እንኳን ደህና መጡ'],
  ['Account Holder', 'Nnannyini Akawunti', 'Mwenye Akaunti', 'Titulaire du compte', 'Nyir\'ikonti', 'Nyiini Akaunti', 'የመለያ ባለቤት'],
  ['Account Name:', 'Erinnya ku Akawunti:', 'Jina la Akaunti:', 'Nom du compte :', 'Izina rya konti:', 'Eiziina rya Akaunti:', 'የመለያ ስም፡'],
  ['Amount paid:', 'Ssente ezisasuddwa:', 'Kiasi kilicholipwa:', 'Montant pay\u00e9 :', 'Amafaranga yishyuwe:', 'Sente ezishashuurwe:', 'የተከፈለ መጠን፡'],
  ['Available Balance', 'Ssente Eziriwo', 'Salio Lililopo', 'Solde disponible', 'Amafaranga ahari', 'Sente Eziriho', 'ያለ ቀሪ ሂሳብ'],
  ['Change language', 'Kyusa olulimi', 'Badilisha lugha', 'Changer de langue', 'Hindura ururimi', 'Hindura orurimi', 'ቋንቋ ቀይር'],
  ['Coming Soon', 'Kijja mangu', 'Inakuja Hivi Karibuni', 'Bient\u00f4t disponible', 'Biraza vuba', 'Nibiija juba', 'በቅርቡ ይመጣል'],
  ['Confirm Withdraw', 'Kakasa Okuggyamu', 'Thibitisha Kutoa Pesa', 'Confirmer le retrait', 'Emeza kubikuza', 'Hamya Okwihamu', 'ገንዘብ ማውጣቱን አረጋግጥ'],
  ['Copy account', 'Koppa akawunti', 'Nakili akaunti', 'Copier le compte', 'Koporora konti', 'Koppa akaunti', 'መለያ ቅዳ'],
  ['Copy link', 'Koppa lyanka', 'Nakili kiungo', 'Copier le lien', 'Koporora umurongo', 'Koppa orunyiriri', 'አገናኝ ቅዳ'],
  ['Copy this', 'Koppa kino', 'Nakili hii', 'Copier ceci', 'Koporora ibi', 'Koppa eki', 'ይህን ቅዳ'],
  ['Current Balance', 'Ssente Eziriwo Kati', 'Salio la Sasa', 'Solde actuel', 'Amafaranga ariho ubu', 'Sente Eziriho Hati', 'አሁን ያለ ቀሪ ሂሳብ'],
  ['Current streak', 'Ennaku z\'obutasalako', 'Mfululizo wa sasa', 'S\u00e9rie en cours', 'Umubare w\'iminsi ikurikiranye', 'Orukurato hati', 'አሁን ያለ ተከታታይ ቀን'],
  ['Customer Service', 'Obuyambi eri Abaguzi', 'Huduma kwa Wateja', 'Service client', 'Serivisi z\'abakiriya', 'Obuhwezi bw\'Abaguzi', 'የደንበኞች አገልግሎት'],
  ['Daily Check-in', 'Okukyalira Buli Lunaku', 'Kuhudhuria Kila Siku', 'Pointage quotidien', 'Kwiyandikisha buri munsi', 'Okwoleka Buri Izooba', 'ዕለታዊ ተመዝግቦ መግባት'],
  ['Deposit Instructions', 'Ebiragiro by\'Okuteeka Ssente', 'Maelekezo ya Kuweka Pesa', 'Instructions de d\u00e9p\u00f4t', 'Amabwiriza yo kubitsa', 'Ebiragiro by\'Okuta Sente', 'የገቢ መመሪያዎች'],
  ['Edit Wallet', 'Kyusa Ensawo', 'Hariri Pochi', 'Modifier le portefeuille', 'Hindura umufuka', 'Hindura Ensaho', 'የገንዘብ ቦርሳ አርም'],
  ['Full name', 'Amannya gonna', 'Jina kamili', 'Nom complet', 'Amazina yose', 'Amaziina goona', 'ሙሉ ስም'],
  ['Go spin', 'Genda ozunguse', 'Nenda uzungushe', 'Aller tourner', 'Genda uzunguze', 'Genda ozengurutse', 'አሽከርክር'],
  ['Help Centre', 'Ekifo ky\'Obuyambi', 'Kituo cha Msaada', 'Centre d\'aide', 'Ikigo cy\'ubufasha', 'Ekicweka ky\'Obuhwezi', 'የእገዛ ማዕከል'],
  ['Invitation Reward', 'Empeera y\'Okuyita', 'Zawadi ya Mwaliko', 'R\u00e9compense de parrainage', 'Igihembo cyo gutumira', 'Empeera y\'Okweta', 'የግብዣ ሽልማት'],
  ['Join Channel', 'Yingira mu Kitundu', 'Jiunge na Chaneli', 'Rejoindre le canal', 'Injira mu muyoboro', 'Taaha omu Kitundu', 'ቻናሉን ተቀላቀል'],
  ['Loading activity\u2026', 'Tuleeta ebipya\u2026', 'Inapakia shughuli\u2026', 'Chargement de l\'activit\u00e9\u2026', 'Birimo gupakirwa\u2026', 'Nituleeta ebisya\u2026', 'እንቅስቃሴዎችን በመጫን ላይ…'],
  ['Mystery Treasure', 'Eky\'obugagga Ekyekusifu', 'Hazina ya Siri', 'Tr\u00e9sor myst\u00e8re', 'Ubutunzi bw\'ibanga', 'Obugaiga Obw\'ekyama', 'ምስጢራዊ ሀብት'],
  ['OPEN CHEST', 'GGULAWO ESSANDUKU', 'FUNGUA SANDUKU', 'OUVRIR LE COFFRE', 'FUNGURA AGASANDUKU', 'IGURA ESANDUUKU', 'ሣጥኑን ክፈት'],
  ['Opening in', 'Kigguka mu', 'Inafunguka baada ya', 'Ouverture dans', 'Bifungura mu', 'Nikyiguka omu', 'የሚከፈተው በ'],
  ['Payment Amount:', 'Omuwendo gw\'Okusasula:', 'Kiasi cha Malipo:', 'Montant du paiement :', 'Amafaranga yo kwishyura:', 'Omuhendo gw\'Okushashura:', 'የክፍያ መጠን፡'],
  ['Payment completed?', 'Osasudde?', 'Malipo yamekamilika?', 'Paiement effectu\u00e9 ?', 'Wishyuye?', 'Oshashwire?', 'ክፍያው ተጠናቋል?'],
  ['Payment reminder', 'Ekijjukizo ky\'okusasula', 'Kikumbusho cha malipo', 'Rappel de paiement', 'Kwibutsa kwishyura', 'Ekijwekyezo ky\'okushashura', 'የክፍያ ማስታወሻ'],
  ['Share URL', 'Gaba Lyanka', 'Shiriki Kiungo', 'Partager le lien', 'Sangiza umurongo', 'Gabana Orunyiriri', 'አገናኙን አጋራ'],
  ['Show password', 'Laga ekisumuluzo', 'Onyesha nenosiri', 'Afficher le mot de passe', 'Erekana ijambobanga', 'Yoreka ekisumuruzo', 'የይለፍ ቃል አሳይ'],
  ['Telegram Group', 'Ekibiina kya Telegram', 'Kikundi cha Telegram', 'Groupe Telegram', 'Itsinda rya Telegram', 'Ekibiina kya Telegram', 'የቴሌግራም ቡድን'],
  ['Total Amount:', 'Omugatte:', 'Jumla ya Kiasi:', 'Montant total :', 'Igiteranyo:', 'Byona hamwe:', 'ጠቅላላ መጠን፡'],
  ['Total Earned', 'Byonna By\'ofunye', 'Jumla Uliyopata', 'Total gagn\u00e9', 'Byose wabonye', 'Byona Ebi Otungire', 'ጠቅላላ የተገኘ'],
  ['Total Invested', 'Byonna By\'oteeseemu', 'Jumla Uliyowekeza', 'Total investi', 'Byose washoye', 'Byona Ebi Oteiremu', 'ጠቅላላ ኢንቨስት የተደረገ'],
  ['TREASURE CHEST', 'ESSANDUKU LY\'OBUGAGGA', 'SANDUKU LA HAZINA', 'COFFRE AU TR\u00c9SOR', 'AGASANDUKU K\'UBUTUNZI', 'ESANDUUKU Y\'OBUGAIGA', 'የሀብት ሣጥን'],
  ['Wallet Account', 'Akawunti y\'Ensawo', 'Akaunti ya Pochi', 'Compte du portefeuille', 'Konti y\'umufuka', 'Akaunti y\'Ensaho', 'የቦርሳ መለያ'],
  ['Wallet Balance', 'Ssente mu Nsawo', 'Salio la Pochi', 'Solde du portefeuille', 'Amafaranga mu mufuka', 'Sente omu Nsaho', 'የቦርሳ ቀሪ ሂሳብ'],
  ['Wallet Provider', 'Kkampuni y\'Ensawo', 'Mtoa Huduma wa Pochi', 'Op\u00e9rateur du portefeuille', 'Utanga serivisi y\'umufuka', 'Kampuni y\'Ensaho', 'የቦርሳ አቅራቢ'],
  ['Wallet saved', 'Ensawo etereddwa', 'Pochi imehifadhiwa', 'Portefeuille enregistr\u00e9', 'Umufuka wabitswe', 'Ensaho ebiikirwe', 'ቦርሳው ተቀምጧል'],
  ['WhatsApp Group', 'Ekibiina kya WhatsApp', 'Kikundi cha WhatsApp', 'Groupe WhatsApp', 'Itsinda rya WhatsApp', 'Ekibiina kya WhatsApp', 'የዋትስአፕ ቡድን'],
  ['WhatsApp Support', 'Obuyambi ku WhatsApp', 'Msaada wa WhatsApp', 'Assistance WhatsApp', 'Ubufasha kuri WhatsApp', 'Obuhwezi aha WhatsApp', 'የዋትስአፕ ድጋፍ'],
  ['Withdrawal Instructions', 'Ebiragiro by\'Okuggyamu Ssente', 'Maelekezo ya Kutoa Pesa', 'Instructions de retrait', 'Amabwiriza yo kubikuza', 'Ebiragiro by\'Okwihamu Sente', 'የገንዘብ ማውጫ መመሪያዎች'],
  ['Withdrawal Wallet', 'Ensawo y\'Okuggyamu', 'Pochi ya Kutoa Pesa', 'Portefeuille de retrait', 'Umufuka wo kubikuza', 'Ensaho y\'Okwihamu', 'የገንዘብ ማውጫ ቦርሳ'],
  ['You opened', 'Oggudde', 'Umefungua', 'Vous avez ouvert', 'Wafunguye', 'Oigwire', 'የከፈቱት'],
  ['You won', 'Owanguddemu', 'Umeshinda', 'Vous avez gagn\u00e9', 'Watsinze', 'Osingwire', 'አሸንፈዋል'],
  ['You\'ll receive:', 'Ojja kufuna:', 'Utapokea:', 'Vous recevrez :', 'Uzabona:', 'Noija kutunga:', 'የሚቀበሉት፡'],
  ['Your Wallet', 'Ensawo Yo', 'Pochi Yako', 'Votre portefeuille', 'Umufuka wawe', 'Ensaho Yaawe', 'የእርስዎ ቦርሳ'],
  ['Account Holder Name', 'Erinnya lya Nnannyini Akawunti', 'Jina la Mwenye Akaunti', 'Nom du titulaire du compte', 'Izina rya nyir\'ikonti', 'Eiziina rya Nyiini Akaunti', 'የመለያ ባለቤት ስም'],
  ['Confirm Login Password', 'Kakasa Ekisumuluzo ky\'Okuyingira', 'Thibitisha Nenosiri la Kuingia', 'Confirmez le mot de passe de connexion', 'Emeza ijambobanga ryo kwinjira', 'Hamya Ekisumuruzo ky\'Okutaaha', 'የመግቢያ የይለፍ ቃል አረጋግጥ'],
  ['Confirm New Password', 'Kakasa Ekisumuluzo Ekiggya', 'Thibitisha Nenosiri Jipya', 'Confirmez le nouveau mot de passe', 'Emeza ijambobanga rishya', 'Hamya Ekisumuruzo Ekisya', 'አዲሱን የይለፍ ቃል አረጋግጥ'],
  ['COPY & PAY', 'KOPPA OSASULE', 'NAKILI NA LIPA', 'COPIER ET PAYER', 'KOPORORA WISHYURE', 'KOPPA OSHASHURE', 'ቅዳና ክፈል'],
  ['Copy account name', 'Koppa erinnya ly\'akawunti', 'Nakili jina la akaunti', 'Copier le nom du compte', 'Koporora izina rya konti', 'Koppa eiziina rya akaunti', 'የመለያ ስም ቅዳ'],
  ['Copy Invite Link', 'Koppa Lyanka ly\'Okuyita', 'Nakili Kiungo cha Mwaliko', 'Copier le lien d\'invitation', 'Koporora umurongo wo gutumira', 'Koppa Orunyiriri rw\'Okweta', 'የግብዣ አገናኝ ቅዳ'],
  ['Could not copy', 'Tekikoppeddwa', 'Imeshindwa kunakili', 'Copie impossible', 'Ntibyashobotse gukoporora', 'Tikikoppirwe', 'መቅዳት አልተቻለም'],
  ['Enter trade password', 'Wandiika ekisumuluzo ky\'okusuubula', 'Weka nenosiri la malipo', 'Entrez le mot de passe de transaction', 'Andika ijambobanga ry\'ubucuruzi', 'Handiika ekisumuruzo ky\'okushuubura', 'የግብይት የይለፍ ቃል ያስገቡ'],
  ['Enter your password.', 'Wandiika ekisumuluzo kyo.', 'Weka nenosiri lako.', 'Entrez votre mot de passe.', 'Andika ijambobanga ryawe.', 'Handiika ekisumuruzo kyaawe.', 'የይለፍ ቃልዎን ያስገቡ።'],
  ['How it works', 'Engeri gye kikolamu', 'Jinsi inavyofanya kazi', 'Comment \u00e7a marche', 'Uko bikora', 'Oku kirikukora', 'እንዴት እንደሚሰራ'],
  ['Login password changed', 'Ekisumuluzo ky\'okuyingira kikyusiddwa', 'Nenosiri la kuingia limebadilishwa', 'Mot de passe de connexion modifi\u00e9', 'Ijambobanga ryo kwinjira ryahinduwe', 'Ekisumuruzo ky\'okutaaha kihindwiirwe', 'የመግቢያ የይለፍ ቃል ተቀይሯል'],
  ['New Login Password', 'Ekisumuluzo Ekiggya eky\'Okuyingira', 'Nenosiri Jipya la Kuingia', 'Nouveau mot de passe de connexion', 'Ijambobanga rishya ryo kwinjira', 'Ekisumuruzo Ekisya ky\'Okutaaha', 'አዲስ የመግቢያ የይለፍ ቃል'],
  ['New Trade Password', 'Ekisumuluzo Ekiggya eky\'Okusuubula', 'Nenosiri Jipya la Malipo', 'Nouveau mot de passe de transaction', 'Ijambobanga rishya ry\'ubucuruzi', 'Ekisumuruzo Ekisya ky\'Okushuubura', 'አዲስ የግብይት የይለፍ ቃል'],
  ['No messages yet.', 'Tewali bubaka.', 'Hakuna ujumbe bado.', 'Aucun message pour l\'instant.', 'Nta butumwa buraboneka.', 'Tihariho butumwa.', 'እስካሁን መልዕክት የለም።'],
  ['No more data', 'Tewali birala', 'Hakuna data zaidi', 'Plus de donn\u00e9es', 'Nta bindi bihari', 'Tihariho bindi', 'ተጨማሪ መረጃ የለም'],
  ['No products yet.', 'Tewali byamaguzi.', 'Hakuna bidhaa bado.', 'Aucun produit pour l\'instant.', 'Nta bicuruzwa biraboneka.', 'Tihariho byamaguzi.', 'እስካሁን ምርት የለም።'],
  ['Nothing here yet.', 'Tewali kantu wano.', 'Hakuna kitu hapa bado.', 'Rien ici pour l\'instant.', 'Nta kintu kiraboneka hano.', 'Tihariho kintu hanu.', 'እዚህ እስካሁን ምንም የለም።'],
  ['Old Login Password', 'Ekisumuluzo Ekikadde eky\'Okuyingira', 'Nenosiri la Zamani la Kuingia', 'Ancien mot de passe de connexion', 'Ijambobanga rya kera ryo kwinjira', 'Ekisumuruzo Ekikuru ky\'Okutaaha', 'የድሮ የመግቢያ የይለፍ ቃል'],
  ['Old Trade Password', 'Ekisumuluzo Ekikadde eky\'Okusuubula', 'Nenosiri la Zamani la Malipo', 'Ancien mot de passe de transaction', 'Ijambobanga rya kera ry\'ubucuruzi', 'Ekisumuruzo Ekikuru ky\'Okushuubura', 'የድሮ የግብይት የይለፍ ቃል'],
  ['Open treasure chest', 'Ggulawo essanduku ly\'obugagga', 'Fungua sanduku la hazina', 'Ouvrir le coffre au tr\u00e9sor', 'Fungura agasanduku k\'ubutunzi', 'Igura esanduuku y\'obugaiga', 'የሀብት ሣጥኑን ክፈት'],
  ['Processing your recharge', 'Tukola ku ssente zo', 'Tunashughulikia malipo yako', 'Traitement de votre recharge', 'Turimo gutunganya ubwishyu bwawe', 'Nitukora aha sente zaawe', 'ሂሳብ መሙላትዎ በመከናወን ላይ ነው'],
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
  ['Payment confirmed', 'Okusasula Kukakasiddwa', 'Malipo Yamethibitishwa', 'Paiement confirm\u00e9', 'Kwishyura Byemejwe', 'Okushashura Kwahamiziibwe', 'ክፍያው ተረጋግጧል'],
  ['Payment not completed', 'Okusasula Tekuwedde', 'Malipo Hayajakamilika', 'Paiement non termin\u00e9', 'Kwishyura Ntibyarangiye', 'Okushashura Tikwahikire', 'ክፍያው አልተጠናቀቀም'],
  ['Still waiting for the provider', '', 'Bado tunasubiri jibu', "Toujours en attente d'une r\u00e9ponse", '', '', 'አሁንም አቅራቢውን በመጠበቅ ላይ ነን'],
  ['Remaining to Earn', 'Ebisigadde Okufuna', 'Kilichobaki Kupata', 'Reste \u00e0 gagner', 'Bisigaye kubona', 'Ebisigaire Okutunga', 'ለማግኘት የቀረ'],
  ['SAVE LOGIN PASSWORD', 'TEREKA EKISUMULUZO KY\'OKUYINGIRA', 'HIFADHI NENOSIRI LA KUINGIA', 'ENREGISTRER LE MOT DE PASSE', 'BIKA IJAMBOBANGA RYO KWINJIRA', 'BIIKA EKISUMURUZO KY\'OKUTAAHA', 'የመግቢያ የይለፍ ቃል አስቀምጥ'],
  ['SAVE TRADE PASSWORD', 'TEREKA EKISUMULUZO KY\'OKUSUUBULA', 'HIFADHI NENOSIRI LA MALIPO', 'ENREGISTRER LE MOT DE PASSE DE TRANSACTION', 'BIKA IJAMBOBANGA RY\'UBUCURUZI', 'BIIKA EKISUMURUZO KY\'OKUSHUUBURA', 'የግብይት የይለፍ ቃል አስቀምጥ'],
  ['Select Payment Method', 'Londa Engeri y\'Okusasula', 'Chagua Njia ya Malipo', 'Choisissez le mode de paiement', 'Hitamo uburyo bwo kwishyura', 'Toorana Omuringo gw\'Okushashura', 'የመክፈያ ዘዴ ይምረጡ'],
  ['Select wallet provider', 'Londa kkampuni y\'ensawo', 'Chagua mtoa huduma wa pochi', 'Choisissez l\'op\u00e9rateur du portefeuille', 'Hitamo utanga serivisi y\'umufuka', 'Toorana kampuni y\'ensaho', 'የቦርሳ አቅራቢ ይምረጡ'],
  ['Tap to retry', 'Nyiga oddemu ogezeeko', 'Gusa ujaribu tena', 'Appuyez pour r\u00e9essayer', 'Kanda wongere ugerageze', 'Kanda ogarukyemu', 'እንደገና ለመሞከር ይንኩ'],
  ['Trade password changed', 'Ekisumuluzo ky\'okusuubula kikyusiddwa', 'Nenosiri la malipo limebadilishwa', 'Mot de passe de transaction modifi\u00e9', 'Ijambobanga ry\'ubucuruzi ryahinduwe', 'Ekisumuruzo ky\'okushuubura kihindwiirwe', 'የግብይት የይለፍ ቃል ተቀይሯል'],
  ['Transaction expires later', 'Okusasula kuggwaako oluvannyuma', 'Muamala utaisha baadaye', 'La transaction expire plus tard', 'Ubwishyu buzarangira nyuma', 'Okushashura nikuhwaho bwanyima', 'ግብይቱ በኋላ ያበቃል'],
  ['Your payment account:', 'Akawunti yo ey\'okusasula:', 'Akaunti yako ya malipo:', 'Votre compte de paiement :', 'Konti yawe yo kwishyura:', 'Akaunti yaawe y\'okushashura:', 'የእርስዎ የመክፈያ መለያ፡'],
  ['account and make payment', 'akawunti osasule', 'akaunti na ulipe', 'compte et effectuez le paiement', 'konti maze wishyure', 'akaunti oshashure', 'መለያ እና ክፍያ ፈጽም'],
  ['Already have an account?', 'Olina dda akawunti?', 'Tayari una akaunti?', 'Vous avez d\u00e9j\u00e0 un compte ?', 'Usanzwe ufite konti?', 'Oine akaunti?', 'መለያ አለዎት?'],
  ['Enter a valid amount', 'Wandiika omuwendo omutuufu', 'Weka kiasi sahihi', 'Entrez un montant valide', 'Andika ingano nyayo', 'Handiika omuhendo ogurikwecwera', 'ትክክለኛ መጠን ያስገቡ'],
  ['Enter a valid amount.', 'Wandiika omuwendo omutuufu.', 'Weka kiasi sahihi.', 'Entrez un montant valide.', 'Andika ingano nyayo.', 'Handiika omuhendo ogurikwecwera.', 'ትክክለኛ መጠን ያስገቡ።'],
  ['Enter treasure chest key', 'Wandiika ekisumuluzo ky\'essanduku', 'Weka ufunguo wa sanduku la hazina', 'Entrez la cl\u00e9 du coffre au tr\u00e9sor', 'Andika urufunguzo rw\'agasanduku', 'Handiika ekishumuruzo ky\'esanduuku', 'የሀብት ሣጥን ቁልፍ ያስገቡ'],
  ['Recharge time: 7*24 hours.', 'Osobola okuteeka ssente essaawa 24, ennaku 7.', 'Muda wa kuweka pesa: saa 24, siku 7.', 'Recharge disponible 24 h/24, 7 j/7.', 'Ushobora kubitsa amasaha 24 ku munsi, iminsi 7.', 'Nobaasa kuta sente eshaaha 24, ebiro 7.', 'የሂሳብ መሙያ ጊዜ፡ 7*24 ሰዓታት።'],
  ['Referral code is required', 'Koodi y\'okuyita yeetaagisa', 'Msimbo wa mwaliko unahitajika', 'Le code de parrainage est obligatoire', 'Kode yo gutumira irakenewe', 'Koodi y\'okweta neeyetengyesa', 'የግብዣ ኮድ ያስፈልጋል'],
  ['Select your wallet provider.', 'Londa kkampuni y\'ensawo yo.', 'Chagua mtoa huduma wa pochi yako.', 'Choisissez l\'op\u00e9rateur de votre portefeuille.', 'Hitamo utanga serivisi y\'umufuka wawe.', 'Toorana kampuni y\'ensaho yaawe.', 'የቦርሳ አቅራቢዎን ይምረጡ።'],
  ['Trade Password (6 digits)', 'Ekisumuluzo ky\'Okusuubula (ennamba 6)', 'Nenosiri la Malipo (tarakimu 6)', 'Mot de passe de transaction (6 chiffres)', 'Ijambobanga ry\'ubucuruzi (imibare 6)', 'Ekisumuruzo ky\'Okushuubura (enamba 6)', 'የግብይት የይለፍ ቃል (6 አሃዞች)'],
  ['Bind your wallet before withdrawing.', 'Teekawo ensawo yo nga tonnaggyamu ssente.', 'Sajili pochi yako kabla ya kutoa pesa.', 'Enregistrez votre portefeuille avant de retirer.', 'Andikisha umufuka wawe mbere yo kubikuza.', 'Taho ensaho yaawe otakaihiremu sente.', 'ገንዘብ ከማውጣትዎ በፊት ቦርሳዎን ያስሩ።'],
  ['Choose PAY-A or PAY B', 'Londa PAY-A oba PAY B', 'Chagua PAY-A au PAY B', 'Choisissez PAY-A ou PAY B', 'Hitamo PAY-A cyangwa PAY B', 'Toorana PAY-A nari PAY B', '='],
  ['Click to refresh the results.', 'Nyiga oddemu olabe ebivudde mu.', 'Bonyeza ili kuonyesha matokeo upya.', 'Cliquez pour actualiser les r\u00e9sultats.', 'Kanda kugira ngo uvugurure ibisubizo.', 'Kanda ogarukyemu oreebe ebyarugiremu.', 'ውጤቱን ለማደስ ጠቅ ያድርጉ።'],
  ['Could not load your plans.', 'Tetusobodde kuggya nteekateeka zo.', 'Imeshindwa kupakia mipango yako.', 'Impossible de charger vos plans.', 'Ntibyashobotse gupakira gahunda zawe.', 'Tikibaasiki kureeta enteekateeka zaawe.', 'እቅዶችዎን መጫን አልተቻለም።'],
  ['Daily spin & bonus wins', 'Okuzungusa buli lunaku n\'ebirabo', 'Kuzungusha kila siku na zawadi', 'Tour quotidien et gains bonus', 'Kuzunguza buri munsi n\'ibihembo', 'Okuzengurutsa buri izooba n\'ebirabo', 'ዕለታዊ ዙር እና የጉርሻ ድሎች'],
  ['Enter the account holder name.', 'Wandiika erinnya lya nnannyini akawunti.', 'Weka jina la mwenye akaunti.', 'Entrez le nom du titulaire du compte.', 'Andika izina rya nyir\'ikonti.', 'Handiika eiziina rya nyiini akaunti.', 'የመለያ ባለቤቱን ስም ያስገቡ።'],
  ['Enter your 6-digit Trade Password.', 'Wandiika ekisumuluzo kyo eky\'okusuubula ekya nnamba 6.', 'Weka nenosiri lako la malipo la tarakimu 6.', 'Entrez votre mot de passe de transaction \u00e0 6 chiffres.', 'Andika ijambobanga ryawe ry\'ubucuruzi rigizwe n\'imibare 6.', 'Handiika ekisumuruzo kyaawe ky\'okushuubura eky\'enamba 6.', 'ባለ 6 አሃዝ የግብይት የይለፍ ቃልዎን ያስገቡ።'],
  ['Enter your current login password.', 'Wandiika ekisumuluzo kyo eky\'okuyingira ekiriwo kati.', 'Weka nenosiri lako la sasa la kuingia.', 'Entrez votre mot de passe de connexion actuel.', 'Andika ijambobanga ryawe ryo kwinjira urimo gukoresha.', 'Handiika ekisumuruzo kyaawe ky\'okutaaha ekiriho hati.', 'አሁን ያለዎትን የመግቢያ የይለፍ ቃል ያስገቡ።'],
  ['Insufficient balance, redirecting to deposit\u2026', 'Ssente tezimala, tukutwala ku kuteeka ssente\u2026', 'Salio halitoshi, tunakupeleka kuweka pesa\u2026', 'Solde insuffisant, redirection vers le d\u00e9p\u00f4t\u2026', 'Amafaranga ntahagije, turimo kukujyana mu kubitsa\u2026', 'Sente tizihikire, nituukutwara aha kuta sente\u2026', 'ቀሪ ሂሳብዎ በቂ አይደለም፣ ወደ ገቢ ገጽ በመሄድ ላይ…'],
  ['Please enter your payment account', 'Wandiika akawunti yo ey\'okusasula', 'Tafadhali weka akaunti yako ya malipo', 'Veuillez saisir votre compte de paiement', 'Nyamuneka andika konti yawe yo kwishyura', 'Handiika akaunti yaawe y\'okushashura', 'እባክዎ የመክፈያ መለያዎን ያስገቡ'],
  ['Please select a payment method', 'Londa engeri y\'okusasula', 'Tafadhali chagua njia ya malipo', 'Veuillez choisir un mode de paiement', 'Nyamuneka hitamo uburyo bwo kwishyura', 'Toorana omuringo gw\'okushashura', 'እባክዎ የመክፈያ ዘዴ ይምረጡ'],
  ['Please select the operator first', 'Sooka olonde kkampuni', 'Tafadhali chagua mtoa huduma kwanza', 'Veuillez d\'abord choisir l\'op\u00e9rateur', 'Nyamuneka banza uhitemo utanga serivisi', 'Banza otoorane kampuni', 'እባክዎ መጀመሪያ አገልግሎት ሰጪውን ይምረጡ'],
  ['Send us your payment message', 'Tuweereze obubaka bw\'okusasula', 'Tutumie ujumbe wa malipo yako', 'Envoyez-nous votre message de paiement', 'Twoherereze ubutumwa bw\'ubwishyu bwawe', 'Otwohereze obutumwa bw\'okushashura', 'የክፍያ መልዕክትዎን ይላኩልን'],
  ['Showing your most recent records', 'Tulaga ebiwandiiko byo ebisembyeyo', 'Tunaonyesha rekodi zako za hivi karibuni', 'Affichage de vos enregistrements les plus r\u00e9cents', 'Twerekana amateka yawe ya vuba', 'Nituyoreka ebihandiiko byaawe ebya hati', 'የቅርብ ጊዜ መዝገቦችዎን በማሳየት ላይ'],
  ['Buying products earns you extra spins.', 'Okugula ebyamaguzi kukuwa okuzungusa okulala.', 'Kununua bidhaa kunakupa nafasi zaidi za kuzungusha.', 'Acheter des produits vous donne des tours suppl\u00e9mentaires.', 'Kugura ibicuruzwa bikugeza ku mahirwe yo kuzunguza.', 'Okugura ebyamaguzi nikikuha okuzengurutsa okundi.', 'ምርቶችን መግዛት ተጨማሪ ዙሮችን ያስገኝልዎታል።'],
  ['Enter a valid wallet account number.', 'Wandiika ennamba ya akawunti y\'ensawo entuufu.', 'Weka namba sahihi ya akaunti ya pochi.', 'Entrez un num\u00e9ro de compte de portefeuille valide.', 'Andika nimero nyayo ya konti y\'umufuka.', 'Handiika enamba ya akaunti y\'ensaho erikwecwera.', 'ትክክለኛ የቦርሳ መለያ ቁጥር ያስገቡ።'],
  ['Enter your current 6-digit trade password.', 'Wandiika ekisumuluzo kyo eky\'okusuubula ekiriwo kati eky\'ennamba 6.', 'Weka nenosiri lako la sasa la malipo la tarakimu 6.', 'Entrez votre mot de passe de transaction actuel \u00e0 6 chiffres.', 'Andika ijambobanga ryawe ry\'ubucuruzi urimo gukoresha rigizwe n\'imibare 6.', 'Handiika ekisumuruzo kyaawe ky\'okushuubura ekiriho hati eky\'enamba 6.', 'አሁን ያለዎትን ባለ 6 አሃዝ የግብይት የይለፍ ቃል ያስገቡ።'],
  ['Login Password (at least 6 characters)', 'Ekisumuluzo ky\'Okuyingira (obutasingako bubonero 6)', 'Nenosiri la Kuingia (angalau herufi 6)', 'Mot de passe de connexion (6 caract\u00e8res minimum)', 'Ijambobanga ryo kwinjira (nibura inyuguti 6)', 'Ekisumuruzo ky\'Okutaaha (obukiri bubonero 6)', 'የመግቢያ የይለፍ ቃል (ቢያንስ 6 ቁምፍ ነገሮች)'],
  ['No channel link is set yet.', 'Tewannabaawo lyanka lya kitundu.', 'Hakuna kiungo cha chaneli kilichowekwa bado.', 'Aucun lien de canal n\'est encore d\u00e9fini.', 'Nta murongo w\'umuyoboro urashyirwaho.', 'Tihariho orunyiriri rw\'ekitundu.', 'እስካሁን የቻናል አገናኝ አልተዘጋጀም።'],
  ['Please enter the treasure chest key', 'Wandiika ekisumuluzo ky\'essanduku ly\'obugagga', 'Tafadhali weka ufunguo wa sanduku la hazina', 'Veuillez saisir la cl\u00e9 du coffre au tr\u00e9sor', 'Nyamuneka andika urufunguzo rw\'agasanduku k\'ubutunzi', 'Handiika ekishumuruzo ky\'esanduuku y\'obugaiga', 'እባክዎ የሀብት ሣጥኑን ቁልፍ ያስገቡ'],
  ['Please enter your actual payment account', 'Wandiika akawunti yo ey\'okusasula ey\'amazima', 'Tafadhali weka akaunti halisi utakayotumia kulipa', 'Veuillez saisir le compte de paiement que vous utiliserez r\u00e9ellement', 'Nyamuneka andika konti nyayo uzakoresha wishyura', 'Handiika akaunti yaawe y\'okushashura ey\'amazima', 'እባክዎ ትክክለኛውን የመክፈያ መለያዎን ያስገቡ'],
  ['Recharges are not available right now.', 'Okuteeka ssente tekusoboka kati.', 'Kuweka pesa hakupatikani kwa sasa.', 'Les recharges ne sont pas disponibles pour le moment.', 'Kubitsa ntibishoboka muri iki gihe.', 'Okuta sente tikirikubaasika hati.', 'ሂሳብ መሙላት አሁን አይገኝም።'],
  ['to check if it is successful', 'okukebera oba kigenze bulungi', 'ili kuangalia kama imefanikiwa', 'pour v\u00e9rifier si le paiement a r\u00e9ussi', 'kugira ngo urebe niba byagenze neza', 'kureeba yaaba kigyenzire gye', 'ስኬታማ መሆኑን ለማረጋገጥ'],
  ['Winnings go straight into your wallet.', 'Ebiwangulwa bigenda butereevu mu nsawo yo.', 'Ushindi huingia moja kwa moja kwenye pochi yako.', 'Les gains vont directement dans votre portefeuille.', 'Ibyo watsindiye bijya ako kanya mu mufuka wawe.', 'Ebi osiingwire nibigyenda butunu omu nsaho yaawe.', 'ያሸነፉት ገንዘብ በቀጥታ ወደ ቦርሳዎ ይገባል።'],
  ['Approve the payment to complete your recharge.', 'Kkiriza okusasula omalirize okuteeka ssente.', 'Idhinisha malipo ili kukamilisha kuweka pesa.', 'Approuvez le paiement pour terminer votre recharge.', 'Emeza ubwishyu kugira ngo urangize kubitsa.', 'Ikiriza okushashura omarizeho okuta sente.', 'ሂሳብ መሙላትዎን ለማጠናቀቅ ክፍያውን ያጽድቁ።'],
  ['Check your phone for the payment prompt.', 'Kebera essimu yo olabe obubaka bw\'okusasula.', 'Angalia simu yako kwa ujumbe wa malipo.', 'V\u00e9rifiez votre t\u00e9l\u00e9phone pour la demande de paiement.', 'Reba kuri telefone yawe ubutumwa bwo kwishyura.', 'Reeba esimu yaawe oreebe obutumwa bw\'okushashura.', 'በስልክዎ ላይ የክፍያ ጥያቄውን ይመልከቱ።'],
  ['Enter the mobile money number to charge.', 'Wandiika ennamba ya mobile money gy\'oggyako ssente.', 'Weka namba ya mobile money itakayotozwa.', 'Entrez le num\u00e9ro mobile money \u00e0 d\u00e9biter.', 'Andika nimero ya mobile money izakurwaho amafaranga.', 'Handiika enamba ya mobile money ei orikwihaho sente.', 'የሚከፈልበትን የሞባይል ገንዘብ ቁጥር ያስገቡ።'],
  ['Enter your key to unlock the reward', 'Wandiika ekisumuluzo kyo oggulewo empeera', 'Weka ufunguo wako ili kufungua zawadi', 'Entrez votre cl\u00e9 pour d\u00e9bloquer la r\u00e9compense', 'Andika urufunguzo rwawe ufungure igihembo', 'Handiika ekishumuruzo kyaawe oshumuurure empeera', 'ሽልማቱን ለመክፈት ቁልፍዎን ያስገቡ'],
  ['Password must be at least 6 characters.', 'Ekisumuluzo kiteekwa okuba n\'obubonero obutasinga mu 6.', 'Nenosiri lazima liwe na angalau herufi 6.', 'Le mot de passe doit comporter au moins 6 caract\u00e8res.', 'Ijambobanga rigomba kuba rifite nibura inyuguti 6.', 'Ekisumuruzo kishemereire kugira obubonero obukiri 6.', 'የይለፍ ቃሉ ቢያንስ 6 ቁምፍ ነገሮች መሆን አለበት።'],
  ['Please do not save old account recharge.', 'Tokozesa kawunti ya dda okuteeka ssente.', 'Tafadhali usitumie akaunti ya zamani kuweka pesa.', 'N\'utilisez pas un ancien compte pour la recharge.', 'Nyamuneka ntugakoreshe konti ya kera wishyura.', 'Otakozesa akaunti ya ira okuta sente.', 'እባክዎ የድሮ መለያ ሂሳብ መሙላትን አያስቀምጡ።'],
  ['The mobile phone number format is incorrect', 'Ennamba ya ssimu tewandiikiddwa bulungi', 'Muundo wa namba ya simu si sahihi', 'Le format du num\u00e9ro de t\u00e9l\u00e9phone est incorrect', 'Imiterere ya nimero ya telefone si nyayo', 'Enamba ya esimu tehandiikirwe gye', 'የሞባይል ስልክ ቁጥሩ ቅርጸት ትክክል አይደለም'],
  ['The two login passwords do not match.', 'Ebisumuluzo ebibiri eby\'okuyingira tebifaanagana.', 'Manenosiri mawili ya kuingia hayafanani.', 'Les deux mots de passe de connexion ne correspondent pas.', 'Amagambobanga yombi yo kwinjira ntahuye.', 'Ebisumuruzo bibiri by\'okutaaha tibirikushushana.', 'ሁለቱ የመግቢያ የይለፍ ቃላት አይመሳሰሉም።'],
  ['The two new passwords do not match.', 'Ebisumuluzo ebiggya ebibiri tebifaanagana.', 'Manenosiri mawili mapya hayafanani.', 'Les deux nouveaux mots de passe ne correspondent pas.', 'Amagambobanga mashya yombi ntahuye.', 'Ebisumuruzo bibiri ebisya tibirikushushana.', 'ሁለቱ አዲስ የይለፍ ቃላት አይመሳሰሉም።'],
  ['Trade Password must be exactly 6 digits.', 'Ekisumuluzo ky\'okusuubula kiteekwa okuba nnamba 6 zokka.', 'Nenosiri la malipo lazima liwe tarakimu 6 haswa.', 'Le mot de passe de transaction doit comporter exactement 6 chiffres.', 'Ijambobanga ry\'ubucuruzi rigomba kuba rigizwe n\'imibare 6 gusa.', 'Ekisumuruzo ky\'okushuubura kishemereire kuba enamba 6 zoonka.', 'የግብይት የይለፍ ቃል በትክክል 6 አሃዞች መሆን አለበት።'],
  ['Earn daily wages by inviting members to invest.', 'Funa ssente buli lunaku ng\'oyita abantu okuteekamu ssente.', 'Pata malipo kila siku kwa kualika wengine kuwekeza.', 'Gagnez chaque jour en invitant des membres \u00e0 investir.', 'Injiza amafaranga buri munsi utumira abandi gushora.', 'Tunga sente buri izooba oyeta abantu kuteeramu sente.', 'አባላትን በመጋበዝ ዕለታዊ ገቢ ያግኙ።'],
  ['One free spin every day, resetting at midnight.', 'Okuzungusa kumu kwa bwereere buli lunaku, nga kuddamu ku ttumbi.', 'Nafasi moja ya bure ya kuzungusha kila siku, inarudia usiku wa manane.', 'Un tour gratuit chaque jour, r\u00e9initialis\u00e9 \u00e0 minuit.', 'Kuzunguza rimwe ku buntu buri munsi, bisubirana saa sita z\'ijoro.', 'Okuzengurutsa rumwe okw\'obusa buri izooba, nikugarukamu aha kiro.', 'በየቀኑ አንድ ነጻ ዙር፣ በእኩለ ሌሊት ይታደሳል።'],
  ['Paste the payment SMS or transaction ID first', 'Sooka oteeke obubaka bw\'okusasula oba nnamba y\'okusasula', 'Kwanza bandika SMS ya malipo au namba ya muamala', 'Collez d\'abord le SMS de paiement ou l\'identifiant de la transaction', 'Banza ushyiremo SMS y\'ubwishyu cyangwa nimero y\'ubwishyu', 'Banza ota obutumwa bw\'okushashura nari enamba y\'okushashura', 'መጀመሪያ የክፍያውን ኤስኤምኤስ ወይም የግብይት መለያ ቁጥር ይለጥፉ'],
  ['The two new trade passwords do not match.', 'Ebisumuluzo ebiggya eby\'okusuubula tebifaanagana.', 'Manenosiri mawili mapya ya malipo hayafanani.', 'Les deux nouveaux mots de passe de transaction ne correspondent pas.', 'Amagambobanga mashya y\'ubucuruzi ntahuye.', 'Ebisumuruzo ebisya by\'okushuubura tibirikushushana.', 'ሁለቱ አዲስ የግብይት የይለፍ ቃላት አይመሳሰሉም።'],
  ['Invite friends. Earn when they buy their first product.', 'Yita mikwano gyo. Ofuna ssente nga bagudde ekyamaguzi kyabwe ekisooka.', 'Alika marafiki. Unapata pesa wanaponunua bidhaa yao ya kwanza.', 'Invitez vos amis. Gagnez lorsqu\'ils ach\u00e8tent leur premier produit.', 'Tumira inshuti. Winjiza amafaranga igihe baguze igicuruzwa cyabo cya mbere.', 'Yeta abanywani baawe. Notunga sente ku barikugura ekyamaguzi kyabo eky\'okubanza.', 'ጓደኞችዎን ይጋብዙ። የመጀመሪያ ምርታቸውን ሲገዙ ያግኙ።'],
  ['Share your link, create your wealth, improve your life.', 'Gaba lyanka lyo, okole obugagga bwo, otereeze obulamu bwo.', 'Shiriki kiungo chako, jenga utajiri wako, boresha maisha yako.', 'Partagez votre lien, b\u00e2tissez votre richesse, am\u00e9liorez votre vie.', 'Sangiza umurongo wawe, wubake ubutunzi bwawe, unoze ubuzima bwawe.', 'Gabana orunyiriri rwaawe, okore obugaiga bwaawe, otebeekanise amagara gaawe.', 'አገናኝዎን ያጋሩ፣ ሀብትዎን ይፍጠሩ፣ ሕይወትዎን ያሻሽሉ።'],
  ['We\'re getting ready. Come back once the countdown ends.', 'Tukyeteekateeka. Komawo essaawa bwe zinaggwaako.', 'Tunajiandaa. Rudi hesabu ya kurudi nyuma itakapoisha.', 'Nous nous pr\u00e9parons. Revenez \u00e0 la fin du compte \u00e0 rebours.', 'Turimo kwitegura. Garuka igihe kubara kuzarangira.', 'Nitweteekateeka. Garuka obu obwire burihwaho.', 'እየተዘጋጀን ነው። ቆጠራው ሲያበቃ ተመልሰው ይምጡ።'],
  ['Your new password must be at least 6 characters.', 'Ekisumuluzo kyo ekiggya kiteekwa okuba n\'obubonero obutasinga mu 6.', 'Nenosiri lako jipya lazima liwe na angalau herufi 6.', 'Votre nouveau mot de passe doit comporter au moins 6 caract\u00e8res.', 'Ijambobanga ryawe rishya rigomba kuba rifite nibura inyuguti 6.', 'Ekisumuruzo kyaawe ekisya kishemereire kugira obubonero obukiri 6.', 'አዲሱ የይለፍ ቃልዎ ቢያንስ 6 ቁምፍ ነገሮች መሆን አለበት።'],
  ['Your new trade password must be exactly 6 digits.', 'Ekisumuluzo kyo ekiggya eky\'okusuubula kiteekwa okuba nnamba 6 zokka.', 'Nenosiri lako jipya la malipo lazima liwe tarakimu 6 haswa.', 'Votre nouveau mot de passe de transaction doit comporter exactement 6 chiffres.', 'Ijambobanga ryawe rishya ry\'ubucuruzi rigomba kuba rigizwe n\'imibare 6 gusa.', 'Ekisumuruzo kyaawe ekisya ky\'okushuubura kishemereire kuba enamba 6 zoonka.', 'አዲሱ የግብይት የይለፍ ቃልዎ በትክክል 6 አሃዞች መሆን አለበት።'],
  ['If deposit is not received, please contact TG customer service.', 'Ssente bwe zitatuuka, tuukirira obuyambi ku TG.', 'Ikiwa malipo hayajapokelewa, tafadhali wasiliana na huduma kwa wateja kwenye TG.', 'Si le d\u00e9p\u00f4t n\'est pas re\u00e7u, contactez le service client sur TG.', 'Niba amafaranga atakiriwe, nyamuneka vugana na serivisi z\'abakiriya kuri TG.', 'Sente ku zitarikuhika, otukirire obuhwezi aha TG.', 'ገቢው ካልደረሰ እባክዎ የቴሌግራም የደንበኞች አገልግሎትን ያነጋግሩ።'],
  ['The payment is expected to be successful in 2-10 minutes.', 'Okusasula kusuubirwa okuggwa mu ddakiika 2-10.', 'Malipo yanatarajiwa kukamilika ndani ya dakika 2-10.', 'Le paiement devrait aboutir en 2 \u00e0 10 minutes.', 'Ubwishyu buteganyijwe kurangira mu minota 2-10.', 'Okushashura nikwetegyerezibwa kuhwa omu dakiika 2-10.', 'ክፍያው በ2-10 ደቂቃዎች ውስጥ ይሳካል ተብሎ ይጠበቃል።'],
  ['Your new password must be different from the old one.', 'Ekisumuluzo kyo ekiggya kiteekwa okuba ekitali kye kikadde.', 'Nenosiri lako jipya lazima liwe tofauti na la zamani.', 'Votre nouveau mot de passe doit \u00eatre diff\u00e9rent de l\'ancien.', 'Ijambobanga ryawe rishya rigomba gutandukana n\'irya kera.', 'Ekisumuruzo kyaawe ekisya kishemereire kuba ekitari kiri ekikuru.', 'አዲሱ የይለፍ ቃልዎ ከድሮው የተለየ መሆን አለበት።'],
  ['Customer service is not set up yet. Please try again later.', 'Obuyambi eri abaguzi tebunnateekebwawo. Ddamu ogezeeko oluvannyuma.', 'Huduma kwa wateja haijawekwa bado. Tafadhali jaribu tena baadaye.', 'Le service client n\'est pas encore configur\u00e9. R\u00e9essayez plus tard.', 'Serivisi z\'abakiriya ntiziratunganywa. Nyamuneka ongera ugerageze nyuma.', 'Obuhwezi bw\'abaguzi tiburateebwaho. Ogarukyemu bwanyima.', 'የደንበኞች አገልግሎት እስካሁን አልተዘጋጀም። እባክዎ ቆይተው እንደገና ይሞክሩ።'],
  ['Your balance will be updated automatically once the payment is confirmed.', 'Ssente zo zijja kukyusibwa zokka okusasula bwe kunaakakasibwa.', 'Salio lako litasasishwa lenyewe mara malipo yatakapothibitishwa.', 'Votre solde sera mis \u00e0 jour automatiquement d\u00e8s la confirmation du paiement.', 'Amafaranga yawe azavugururwa wenyine ubwishyu bumaze kwemezwa.', 'Sente zaawe nizihindurwa zoonka okushashura ku kurihamibwa.', 'ክፍያው ከተረጋገጠ በኋላ ቀሪ ሂሳብዎ በራስ-ሰር ይሻሻላል።'],
  ['Your new trade password must be different from the old one.', 'Ekisumuluzo kyo ekiggya eky\'okusuubula kiteekwa okuba ekitali kye kikadde.', 'Nenosiri lako jipya la malipo lazima liwe tofauti na la zamani.', 'Votre nouveau mot de passe de transaction doit \u00eatre diff\u00e9rent de l\'ancien.', 'Ijambobanga ryawe rishya ry\'ubucuruzi rigomba gutandukana n\'irya kera.', 'Ekisumuruzo kyaawe ekisya ky\'okushuubura kishemereire kuba ekitari kiri ekikuru.', 'አዲሱ የግብይት የይለፍ ቃልዎ ከድሮው የተለየ መሆን አለበት።'],
  ['Not confirmed yet. Approve the payment prompt on your phone, then tap Verify again.', 'Tekunnakakasibwa. Kkiriza obubaka bw\'okusasula ku ssimu yo, oluvannyuma oddemu onyige Kakasa.', 'Bado hayajathibitishwa. Idhinisha ujumbe wa malipo kwenye simu yako, kisha gusa Hakiki tena.', 'Pas encore confirm\u00e9. Approuvez la demande de paiement sur votre t\u00e9l\u00e9phone, puis appuyez de nouveau sur V\u00e9rifier.', 'Ntibiremezwa. Emeza ubutumwa bwo kwishyura kuri telefone yawe, hanyuma wongere ukande Genzura.', 'Tikirahamibwa. Ikiriza obutumwa bw\'okushashura aha simu yaawe, bwanyima ogarukyemu okande Hamya.', 'እስካሁን አልተረጋገጠም። በስልክዎ ላይ የክፍያ ጥያቄውን ያጽድቁ፣ ከዚያ እንደገና «አረጋግጥ» ን ይንኩ።'],
  ['Your trade password is your 6-digit PIN used to confirm withdrawals and other sensitive actions.', 'Ekisumuluzo kyo eky\'okusuubula ye nnamba 6 z\'okozesa okukakasa okuggyamu ssente n\'ebirala ebikulu.', 'Nenosiri lako la malipo ni PIN ya tarakimu 6 unayotumia kuthibitisha kutoa pesa na mambo mengine nyeti.', 'Votre mot de passe de transaction est le code \u00e0 6 chiffres qui confirme vos retraits et autres op\u00e9rations sensibles.', 'Ijambobanga ryawe ry\'ubucuruzi ni PIN y\'imibare 6 ukoresha wemeza kubikuza n\'ibindi bikorwa by\'ingenzi.', 'Ekisumuruzo kyaawe ky\'okushuubura n\'enamba 6 ezi orikukozesa okuhamya okwihamu sente n\'ebindi ebikuru.', 'የግብይት የይለፍ ቃልዎ ገንዘብ ማውጣትንና ሌሎች ወሳኝ ተግባራትን ለማረጋገጥ የሚጠቀሙበት ባለ 6 አሃዝ ፒን ነው።'],
  ['A referral code is required to sign up. Ask the person who invited you for theirs.', 'Weetaaga koodi y\'okuyita okwewandiisa. Saba oyo eyakuyise akuwe eyiye.', 'Msimbo wa mwaliko unahitajika ili kujisajili. Muulize aliyekualika akupe wake.', 'Un code de parrainage est n\u00e9cessaire pour s\'inscrire. Demandez le sien \u00e0 la personne qui vous a invit\u00e9.', 'Kode yo gutumira irakenewe kugira ngo wiyandikishe. Saba uwagutumiye akuhe iye.', 'Noyetenga koodi y\'okweta kwewandiisa. Shaba ou akweeta akuhe eye.', 'ለመመዝገብ የግብዣ ኮድ ያስፈልጋል። ከጋበዘዎት ሰው ኮዱን ይጠይቁ።'],
  ['Install it on your phone for faster access, and open it straight from your home screen.', 'Giteeke ku ssimu yo osobole okugituukako mangu, era ogigulewo butereevu okuva ku ntikko ya ssimu yo.', 'Isakinishe kwenye simu yako ili kuifikia haraka, na uifungue moja kwa moja kutoka skrini ya nyumbani.', 'Installez-la sur votre t\u00e9l\u00e9phone pour un acc\u00e8s plus rapide, et ouvrez-la directement depuis votre \u00e9cran d\'accueil.', 'Yishyire kuri telefone yawe kugira ngo uyigereho vuba, unayifungure uhereye ku rupapuro rwawe rw\'ibanze.', 'Giteere aha simu yaawe obaase kugihikaho juba, kandi ogyigure butunu kuruga aha karatasi kaawe ak\'okubanza.', 'ፈጣን ለመድረስ በስልክዎ ላይ ይጫኑት፣ እና በቀጥታ ከመነሻ ማያ ገጽዎ ይክፈቱት።'],
  ['Please fill in your payment account accurately, incorrect filling may result in the loss of the transferred funds.', 'Wandiika akawunti yo ey\'okusasula obulungi; bw\'ogiwandiika obubi osobola okufiirwa ssente z\'oweerezza.', 'Tafadhali jaza akaunti yako ya malipo kwa usahihi; ukikosea unaweza kupoteza pesa ulizotuma.', 'Veuillez saisir votre compte de paiement avec exactitude ; une erreur peut entra\u00eener la perte des fonds transf\u00e9r\u00e9s.', 'Nyamuneka andika konti yawe yo kwishyura neza; ukosheje ushobora gutakaza amafaranga wohereje.', 'Handiika akaunti yaawe y\'okushashura gye; ku orikuhandiika kubi noobaasa kufeerwa sente ezi ohereize.', 'እባክዎ የመክፈያ መለያዎን በትክክል ያስገቡ፣ የተሳሳተ መሙላት የተላለፈው ገንዘብ እንዲጠፋ ሊያደርግ ይችላል።'],
  ['Please fill in your payment method and the actual payment account you will use to make the payment.', 'Wandiika engeri y\'okusasula n\'akawunti ey\'amazima gy\'onookozesa okusasula.', 'Tafadhali jaza njia ya malipo na akaunti halisi utakayotumia kulipa.', 'Veuillez indiquer votre mode de paiement et le compte que vous utiliserez r\u00e9ellement pour payer.', 'Nyamuneka andika uburyo bwo kwishyura na konti nyayo uzakoresha wishyura.', 'Handiika omuringo gw\'okushashura n\'akaunti ey\'amazima ei orikwija kukozesa okushashura.', 'እባክዎ የመክፈያ ዘዴዎን እና ክፍያውን ለመፈጸም የሚጠቀሙበትን ትክክለኛ የመክፈያ መለያ ያስገቡ።'],
  ['Paste the whole confirmation message your phone received after you sent the money. Our team checks it and credits your balance.', 'Teeka obubaka bwonna obwakakasa obwatuuse ku ssimu yo nga omaze okusindika ssente. Ekibiina kyaffe kibukebera ne bakuteekera ssente.', 'Bandika ujumbe wote wa uthibitisho uliopokelewa kwenye simu yako baada ya kutuma pesa. Timu yetu itauangalia na kuongeza salio lako.', 'Collez l\'int\u00e9gralit\u00e9 du message de confirmation re\u00e7u sur votre t\u00e9l\u00e9phone apr\u00e8s l\'envoi de l\'argent. Notre \u00e9quipe le v\u00e9rifie et cr\u00e9dite votre solde.', 'Shyiramo ubutumwa bwose bwo kwemeza telefone yawe yakiriye nyuma yo kohereza amafaranga. Ikipe yacu irabusuzuma maze ikongera amafaranga yawe.', 'Ota obutumwa bwona obw\'okuhamya obu esimu yaawe eyakiire bwanyima y\'okutuma sente. Ekibiina kyaitu nikibureeba kandi bakakwongyeza sente.', 'ገንዘቡን ከላኩ በኋላ ስልክዎ የተቀበለውን ሙሉ የማረጋገጫ መልዕክት ይለጥፉ። ቡድናችን ይመረምረውና ቀሪ ሂሳብዎ ላይ ይጨምራል።'],
  // ── Added by add-i18n-coverage.py after measuring the real screens ──
  // Everything below was found by find-untranslated.py driving the built
  // app in Swahili and reading back every visible text node -- not by a
  // regex over the sources, which is how they were missed in the first
  // place. 'Failed' and 'Paid' are the two the owner named himself.
  ['Paid', 'Kisasuddwa', 'Imelipwa', 'Payé', 'Byishyuwe', 'Kishashwirwe', 'ተከፍሏል'],
  ['Failed', 'Kigaanye', 'Imeshindwa', 'Échoué', 'Byanze', 'Kyaremeire', 'አልተሳካም'],
  ['Pending', 'Kilindirira', 'Inasubiri', 'En attente', 'Birategerejwe', 'Nikitegyereza', 'በመጠባበቅ ላይ'],
  ['Active', 'Kikola', 'Inaendelea', 'En cours', 'Birakomeza', 'Nikikora', 'ንቁ'],
  ['Completed', 'Kiwedde', 'Imekamilika', 'Terminé', 'Byarangiye', 'Kihikire', 'ተጠናቋል'],
  ['No active plans right now', 'Tewali nteekateeka ekola kati', 'Hakuna mipango inayoendelea sasa', 'Aucun plan actif pour le moment', 'Nta gahunda irakora ubu', 'Tihariho nteekateeka erikukora hati', 'አሁን ንቁ እቅዶች የሉም'],
  ['No active plans. Check Completed to see the ones that finished.', 'Tewali nteekateeka ekola. Nyiga Kiwedde okulaba ezo ezaggwa.', 'Hakuna mipango inayoendelea. Gusa Imekamilika kuona iliyokwisha.', 'Aucun plan actif. Ouvrez Terminé pour voir ceux qui sont arrivés à terme.', 'Nta gahunda irakora. Kanda Byarangiye urebe izarangiye.', 'Tihariho nteekateeka erikukora. Kanda Kihikire kureeba ezo ezahwire.', 'ንቁ እቅዶች የሉም። ያበቁትን ለማየት «ተጠናቋል» ን ይመልከቱ።'],
  ['Transaction', 'Okukyusa ssente', 'Muamala', '=', 'Igikorwa', 'Okuhingura sente', 'ግብይት'],
  ['OK', 'Kale', 'Sawa', '=', 'Yego', 'Kale', 'እሺ'],
  ['days', 'ennaku', 'siku', 'jours', 'iminsi', 'ebiro', 'ቀናት'],
  ['Bind Wallet', 'Teeka Ensawo', 'Sajili Pochi', 'Associer le portefeuille', 'Andika umufuka', 'Teeka Ensaho', 'ቦርሳ አስር'],
  ['Change Wallet', 'Kyusa Ensawo', 'Badilisha Pochi', 'Changer de portefeuille', 'Hindura umufuka', 'Hindura Ensaho', 'ቦርሳ ቀይር'],
  ['NO WALLET BOUND', 'TEWALI NSAWO ETEEKEDDWA', 'HAKUNA POCHI ILIYOSAJILIWA', 'AUCUN PORTEFEUILLE ASSOCIÉ', 'NTA MUFUKA WANDITSWE', 'TIHARIHO NSAHO ETEIREHO', 'ምንም ቦርሳ አልተያያዘም'],
  ['Get the mobile app', 'Funa pulogulaamu ya ssimu', 'Pata programu ya simu', 'Obtenez l\'application mobile', 'Kura porogaramu ya telefone', 'Tunga porogaraamu ya esimu', 'የሞባይል መተግበሪያውን ያግኙ'],
  ['Manage your withdrawal wallet', 'Ddukanya ensawo yo ey\'okuggyamu ssente', 'Dhibiti pochi yako ya kutoa pesa', 'Gérez votre portefeuille de retrait', 'Genzura umufuka wawe wo kubikuza', 'Jwara ensaho yaawe y\'okwihamu sente', 'የገንዘብ ማውጫ ቦርሳዎን ያስተዳድሩ'],
  ['Transaction history', 'Ebyafaayo by\'ensimbi', 'Historia ya miamala', 'Historique des transactions', 'Amateka y\'ibikorwa', 'Ebyafaayo bya sente', 'የግብይት ታሪክ'],
  ['Notifications & mail', 'Obubaka n\'ebirango', 'Arifa na barua', 'Notifications et messages', 'Amatangazo n\'ubutumwa', 'Obutumwa n\'ebirango', 'ማሳወቂያዎች እና መልዕክቶች'],
  ['Change login password', 'Kyusa ekisumuluzo ky\'okuyingira', 'Badilisha nenosiri la kuingia', 'Changer le mot de passe de connexion', 'Hindura ijambobanga ryo kwinjira', 'Hindura ekisumuruzo ky\'okutaaha', 'የመግቢያ የይለፍ ቃል ቀይር'],
  ['Change trade / withdrawal password', 'Kyusa ekisumuluzo ky\'okusuubula / okuggyamu', 'Badilisha nenosiri la malipo / kutoa pesa', 'Changer le mot de passe de transaction / retrait', 'Hindura ijambobanga ry\'ubucuruzi / ryo kubikuza', 'Hindura ekisumuruzo ky\'okushuubura / okwihamu', 'የግብይት / የገንዘብ ማውጫ የይለፍ ቃል ቀይር'],
  ['Enter old password', 'Wandiika ekisumuluzo ekikadde', 'Weka nenosiri la zamani', 'Entrez l\'ancien mot de passe', 'Andika ijambobanga rya kera', 'Handiika ekisumuruzo ekikuru', 'የድሮ የይለፍ ቃል ያስገቡ'],
  ['Enter new password', 'Wandiika ekisumuluzo ekiggya', 'Weka nenosiri jipya', 'Entrez le nouveau mot de passe', 'Andika ijambobanga rishya', 'Handiika ekisumuruzo ekisya', 'አዲስ የይለፍ ቃል ያስገቡ'],
  ['Re-enter new password', 'Ddamu owandiike ekisumuluzo ekiggya', 'Weka tena nenosiri jipya', 'Saisissez-le à nouveau', 'Ongera wandike ijambobanga rishya', 'Garuka ohandiike ekisumuruzo ekisya', 'አዲሱን የይለፍ ቃል እንደገና ያስገቡ'],
  ['Enter old 6-digit PIN', 'Wandiika PIN enkadde ey\'ennamba 6', 'Weka PIN ya zamani ya tarakimu 6', 'Entrez l\'ancien code à 6 chiffres', 'Andika PIN ya kera y\'imibare 6', 'Handiika PIN enkuru y\'enamba 6', 'የድሮ ባለ 6 አሃዝ ፒን ያስገቡ'],
  ['Enter new 6-digit PIN', 'Wandiika PIN empya ey\'ennamba 6', 'Weka PIN mpya ya tarakimu 6', 'Entrez le nouveau code à 6 chiffres', 'Andika PIN nshya y\'imibare 6', 'Handiika PIN ensya y\'enamba 6', 'አዲስ ባለ 6 አሃዝ ፒን ያስገቡ'],
  ['Re-enter new 6-digit PIN', 'Ddamu owandiike PIN empya ey\'ennamba 6', 'Weka tena PIN mpya ya tarakimu 6', 'Saisissez à nouveau le nouveau code à 6 chiffres', 'Ongera wandike PIN nshya y\'imibare 6', 'Garuka ohandiike PIN ensya y\'enamba 6', 'አዲሱን ባለ 6 አሃዝ ፒን እንደገና ያስገቡ'],
  ['No spins left. Your next free spin unlocks at midnight.', 'Tewali kuzungusa kusigadde. Okuzungusa okw\'obwereere okuddako kujja mu ttumbi.', 'Hakuna mizungusho iliyobaki. Mzungusho wako wa bure unaofuata unafunguka usiku wa manane.', 'Plus de tours disponibles. Votre prochain tour gratuit s\'ouvre à minuit.', 'Nta kuzunguza gusigaye. Ukuzunguza kwawe k\'ubuntu gukurikira gutangira saa sita z\'ijoro.', 'Tihariho kuzengurutsa kusigaire. Okuzengurutsa kwaawe kw\'obusa nikwija aha kiro.', 'ምንም ዙር የለም። ቀጣዩ ነጻ ዙርዎ በእኩለ ሌሊት ይከፈታል።'],
  ['1 spin available', 'Okuzungusa 1 kuliwo', 'Mzungusho 1 unapatikana', '1 tour disponible', 'Kuzunguza 1 gurahari', 'Okuzengurutsa 1 kuriho', '1 ዙር ይገኛል'],
  ['Contact support for help with your account.', 'Tuukirira abayambi ku bikwata ku akawunti yo.', 'Wasiliana na msaada kwa usaidizi wa akaunti yako.', 'Contactez l\'assistance pour toute question sur votre compte.', 'Vugana na serivisi y\'abakiriya ku bibazo bya konti yawe.', 'Hikirira abahwezi ahabw\'akaunti yaawe.', 'ለመለያዎ እገዛ ድጋፍን ያነጋግሩ።'],
  ['Uganda\'s boldest way to grow your money', 'Engeri esinga obuvumu mu Uganda okukuza ssente zo', 'Njia jasiri zaidi Uganda ya kukuza pesa zako', 'La façon la plus audacieuse d\'Ouganda de faire fructifier votre argent', 'Inzira ishize amanga cyane mu Uganda yo kwungura amafaranga yawe', 'Omuringo ogurikukira obumanzi muri Uganda kukuza sente zaawe', 'ገንዘብዎን የሚያሳድጉበት ደፋር መንገድ'],
  ['If nothing happens, the app is already installed — open it from your home screen. On iPhone, use Share then "Add to Home Screen".', 'Bwe watabaawo kantu, pulogulaamu eteekeddwawo dda — gigguleko ku ssemasomero lyo. Ku iPhone, kozesa Share olyoke oyongere "Add to Home Screen".', 'Kama hakuna kinachotokea, programu imesakinishwa tayari — ifungue kutoka skrini yako ya kwanza. Kwenye iPhone, tumia Share kisha "Add to Home Screen".', "Si rien ne se passe, l'application est déjà installée — ouvrez-la depuis votre écran d'accueil. Sur iPhone, utilisez Partager puis « Sur l'écran d'accueil ».", 'Niba nta kibaye, porogaramu yamaze gushyirwaho — ifungure ku rupapuro rwawe rw’ibanze. Kuri iPhone, koresha Share hanyuma "Add to Home Screen".', 'Ku kutaribaho kintu, porogaraamu yaateirweho — gyigyure aha ndabiro yaawe. Aha iPhone, kozesa Share reero “Add to Home Screen”.', 'ምንም ካልተከሰተ መተግበሪያው አስቀድሞ ተጭኗል — ከመነሻ ማያ ገጽዎ ይክፈቱት። በአይፎን ላይ «አጋራ» ን ከዚያ «ወደ መነሻ ማያ ገጽ ጨምር» ን ይጠቀሙ።'],
  // The LETTER is what identifies a payment method, and it is deliberately
  // kept: the admin panel where he configures these still says PAY-A / PAY B,
  // so a member naming one is still unambiguous whichever language he reads.
  // Only the English word around it is translated.
  ['PAY-A', 'SASULA-A', 'LIPA-A', 'PAYER-A', 'ISHYURA-A', 'SHASHURA-A', '='],
  ['PAY B', 'SASULA B', 'LIPA B', 'PAYER B', 'ISHYURA B', 'SHASHURA B', '='],
  // The founder-account wording: what the very FIRST member of a new country
  // sees on Sign Up, when there is no referral code for them to type yet.
  // Found only after the coverage sweep was made to render that state -- the
  // fixture had always sent referralRequired:true, so this pair of sentences
  // had never once been on screen while anything was measuring.
  ['Referral code (optional)', "Koodi y'okuyita (teetaagisa)", 'Msimbo wa mwaliko (si lazima)', 'Code de parrainage (facultatif)', 'Kode yo gutumira (ntikenewe)', "Koodi y'okweta (tikyetengyesa)", 'የግብዣ ኮድ (አማራጭ)'],
  // ── Popup messages, and the activity ticker's own verbs ──
  // A popup only appears when something goes WRONG, and the coverage
  // sweep walks every screen successfully -- so 58 notify() call sites
  // existed and exactly one had ever been on screen while anything was
  // measuring. Found by extracting the arguments of every call site
  // instead. The ticker verbs had never rendered either: its fixture
  // fed it an empty feed.
  ['Could not load your account', 'Tetusobodde kuzuula akawunti yo', 'Imeshindwa kupakia akaunti yako', 'Impossible de charger votre compte', 'Ntibyashobotse gupakira konti yawe', 'Tikibaasiikire kureeta akaunti yaawe', 'መለያዎን መጫን አልተቻለም'],
  ['Could not complete registration', 'Tetusobodde kumaliriza kwewandiisa', 'Imeshindwa kukamilisha usajili', 'Impossible de finaliser l\'inscription', 'Ntibyashobotse kurangiza kwiyandikisha', 'Tikibaasiikire kumaliriza okwehandiisa', 'ምዝገባውን ማጠናቀቅ አልተቻለም'],
  ['Could not save your wallet.', 'Tetusobodde kutereka nsawo yo.', 'Imeshindwa kuhifadhi pochi yako.', 'Impossible d\'enregistrer votre portefeuille.', 'Ntibyashobotse kubika umufuka wawe.', 'Tikibaasiikire kubiika ensaho yaawe.', 'ቦርሳዎን ማስቀመጥ አልተቻለም።'],
  ['Could not start recharge', 'Tetusobodde kutandika kuteeka ssente', 'Imeshindwa kuanza kuweka pesa', 'Impossible de lancer la recharge', 'Ntibyashobotse gutangira kubitsa', 'Tikibaasiikire kutandika kuta sente', 'ሂሳብ መሙላትን መጀመር አልተቻለም'],
  ['Could not request withdrawal.', 'Tetusobodde kusaba kuggyamu ssente.', 'Imeshindwa kuomba kutoa pesa.', 'Impossible de demander le retrait.', 'Ntibyashobotse gusaba kubikuza.', 'Tikibaasiikire kushaba okwihamu sente.', 'ገንዘብ ማውጣትን መጠየቅ አልተቻለም።'],
  ['Could not complete purchase', 'Tetusobodde kumaliriza kugula', 'Imeshindwa kukamilisha ununuzi', 'Impossible de finaliser l\'achat', 'Ntibyashobotse kurangiza kugura', 'Tikibaasiikire kumaliriza okugura', 'ግዢውን ማጠናቀቅ አልተቻለም'],
  ['Could not check in', 'Tetusobodde kukyalira', 'Imeshindwa kuhudhuria', 'Impossible de pointer', 'Ntibyashobotse kwiyandikisha', 'Tikibaasiikire kwoleka', 'ተመዝግቦ መግባት አልተቻለም'],
  ['Could not change your trade password.', 'Tetusobodde kukyusa kisumuluzo kyo eky\'okusuubula.', 'Imeshindwa kubadilisha nenosiri lako la malipo.', 'Impossible de changer votre mot de passe de transaction.', 'Ntibyashobotse guhindura ijambobanga ryawe ry\'ubucuruzi.', 'Tikibaasiikire kuhindura ekisumuruzo kyaawe ky\'okushuubura.', 'የግብይት የይለፍ ቃልዎን መቀየር አልተቻለም።'],
  ['Could not check right now', 'Tetusobodde kukebera kati', 'Imeshindwa kuangalia kwa sasa', 'Vérification impossible pour le moment', 'Ntibyashobotse kugenzura ubu', 'Tikibaasiikire kureeba hati', 'አሁን ማረጋገጥ አልተቻለም'],
  ['Could not submit this right now', 'Tetusobodde kusindika kino kati', 'Imeshindwa kuwasilisha hili kwa sasa', 'Envoi impossible pour le moment', 'Ntibyashobotse kohereza ibi ubu', 'Tikibaasiikire kutuma eki hati', 'አሁን ይህን መላክ አልተቻለም'],
  ['That is not your current login password.', 'Ekyo si kisumuluzo kyo kya kati eky\'okuyingira.', 'Hilo si nenosiri lako la sasa la kuingia.', 'Ce n\'est pas votre mot de passe de connexion actuel.', 'Iryo si ijambobanga ryawe rigezweho ryo kwinjira.', 'Ekyo tikisumuruzo kyaawe kya hati eky\'okutaaha.', 'ይህ አሁን ያለዎት የመግቢያ የይለፍ ቃል አይደለም።'],
  ['That key did not open the chest.', 'Ekisumuluzo ekyo tekiggudde ssanduku.', 'Ufunguo huo haukufungua sanduku.', 'Cette clé n\'a pas ouvert le coffre.', 'Urwo rufunguzo ntirwafunguye agasanduku.', 'Ekishumuruzo ekyo tikyigwire esanduuku.', 'ያ ቁልፍ ሣጥኑን አልከፈተም።'],
  ['The spin could not be completed.', 'Okuzungusa tekusobose kuggwa.', 'Mzungusho haukukamilika.', 'Le tour n\'a pas pu être terminé.', 'Ukuzunguza ntikwashoboye kurangira.', 'Okuzengurutsa tikibaasiikire kuhika.', 'ዙሩን ማጠናቀቅ አልተቻለም።'],
  ['That referral code is invalid. Continuing without it.', 'Koodi y\'okuyita eyo si ntuufu. Tugenda mu maaso nga tetugikozesa.', 'Msimbo huo wa mwaliko si sahihi. Tunaendelea bila huo.', 'Ce code de parrainage est invalide. Nous continuons sans lui.', 'Iyo kode yo gutumira ntiyemewe. Turakomeza tutayikoresheje.', 'Koodi y\'okweta egyo tehikire. Nitugyenda omu maisho tutarikugikozesa.', 'ያ የግብዣ ኮድ ልክ አይደለም። ያለ እሱ ይቀጥላል።'],
  ['Not confirmed yet. Paste the payment message below and submit it.', 'Tekinnakakasibwa. Teeka obubaka bw\'okusasula wammanga obusindike.', 'Bado haijathibitishwa. Bandika ujumbe wa malipo hapa chini na uwasilishe.', 'Pas encore confirmé. Collez le message de paiement ci-dessous et envoyez-le.', 'Ntibirasuzumwa. Shyiramo ubutumwa bwo kwishyura hasi maze ubwohereze.', 'Tikirahamibwa. Ota obutumwa bw\'okushashura ahansi kandi obutume.', 'እስካሁን አልተረጋገጠም። የክፍያ መልዕክቱን ከታች ይለጥፉና ይላኩት።'],
  ['Submitted', 'Kisindikiddwa', 'Imewasilishwa', 'Envoyé', 'Byoherejwe', 'Kitumirwe', 'ተልኳል'],
  ['The payment request timed out before it was approved on the phone. Nothing was taken. Start a new recharge to try again.', 'Okusaba okusasula kwaggwaako nga tekukkirizibbwa ku ssimu. Tewali ssente eziggiddwa. Tandika okuteekamu ssente okuppya.', 'Ombi la malipo limeisha muda kabla ya kuidhinishwa kwenye simu. Hakuna pesa iliyochukuliwa. Anza kuweka pesa tena.', "La demande de paiement a expiré avant d'être approuvée sur le téléphone. Rien n'a été prélevé. Lancez une nouvelle recharge.", 'Icyifuzo cyo kwishyura cyarangiye mbere yuko cyemezwa kuri telefone. Nta mafaranga yafashwe. Tangira kubitsa bushya.', 'Okushaba okushashura kukahwa kitakaikirizibwa aha simu. Tihariho sente ezihiirwe. Tandika kuteeramu sente burundi.', 'የክፍያ ጥያቄው በስልኩ ላይ ሳይጸድቅ ጊዜው አልፎበታል። ምንም አልተወሰደም። እንደገና ለመሞከር አዲስ ሂሳብ መሙላት ይጀምሩ።'],
  ['topped up', 'yateekamu ssente', 'ameweka pesa', 'a rechargé', 'yabitsa', 'yaateeramu sente', 'ሂሳብ ሞላ'],
  ['cashed out', 'yaggyamu ssente', 'ametoa pesa', 'a retiré', 'yabikuje', 'yaayihamu sente', 'ገንዘብ አወጣ'],
  ['just deposited', 'yaakateekamu ssente', 'ameweka pesa hivi punde', 'vient de recharger', 'aherutse kubitsa', 'yaahingwire kuteeramu sente', 'አሁን ገቢ አደረገ'],
  ['just withdrew', 'yaakaggyamu ssente', 'ametoa pesa hivi punde', 'vient de retirer', 'aherutse kubikuza', 'yaahingwire kwihamu sente', 'አሁን ገንዘብ አወጣ'],
  // ── Strings on the CURRENT screens that had no row in any language; Amharic only for now (other cells blank = English). ──
  ['or', '', '', 'ou', '', '', 'ወይም'],
  ['Asset', '', '', 'Actif', '', '', 'ንብረት'],
  ['Assets', '', '', 'Actifs', '', '', 'ንብረቶች'],
  ['Availability', '', '', 'Disponibilité', '', '', 'ተገኝነት'],
  ['Claim', '', '', 'Réclamer', '', '', 'ጠይቅ'],
  ['Claimed', '', '', 'Réclamé', '', '', 'ተጠይቋል'],
  ['Connecting…', '', '', 'Connexion en cours…', '', '', 'በመገናኘት ላይ…'],
  ['Cost', '', '', 'Coût', '', '', 'ወጪ'],
  ['Earnings', '', '', 'Gains', '', '', 'ገቢዎች'],
  ['Income', '', '', 'Revenus', '', '', 'ገቢ'],
  ['Info', '', '', 'Infos', '', '', 'መረጃ'],
  ['Invested', '', '', 'Investi', '', '', 'ኢንቨስት የተደረገ'],
  ['Invite', '', '', 'Inviter', '', '', 'ጋብዝ'],
  ['Network', '', '', 'Réseau', '', '', 'አውታረ መረብ'],
  ['Choco', '', '', '', '', '', '='],
  ['Profile', '', '', 'Profil', '', '', 'መገለጫ'],
  ['Recharges', '', '', '', '', '', 'ሂሳብ መሙላቶች'],
  ['Register', '', '', 'S\'inscrire', '', '', 'ተመዝገብ'],
  ['Sending…', '', '', 'Envoi en cours…', '', '', 'በመላክ ላይ…'],
  ['Support', '', '', 'Assistance', '', '', 'ድጋፍ'],
  ['Term', '', '', 'Durée', '', '', 'ጊዜ'],
  ['Withdrawals', '', '', 'Retraits', '', '', 'ገንዘብ ማውጣቶች'],
  ['6-digit code', '', '', 'Code à 6 chiffres', '', '', 'ባለ 6 አሃዝ ኮድ'],
  ['Account holder', '', '', 'Titulaire du compte', '', '', 'የመለያ ባለቤት'],
  ['After submitting', '', '', 'Après l\'envoi', '', '', 'ከላኩ በኋላ'],
  ['All Referrals', '', '', 'Tous les filleuls', '', '', 'ሁሉም ግብዣዎች'],
  ['Amount (USDT)', '', '', 'Montant (USDT)', '', '', 'መጠን (USDT)'],
  ['Buy Asset', '', '', 'Acheter l\'actif', '', '', 'ንብረት ግዛ'],
  ['Check In', '', '', 'Pointer', '', '', 'ተመዝግበህ ግባ'],
  ['Confirm Investment', '', '', 'Confirmer l\'investissement', '', '', 'ኢንቨስትመንቱን አረጋግጥ'],
  ['Confirm Recharge', '', '', 'Confirmer la recharge', '', '', 'ሂሳብ መሙላቱን አረጋግጥ'],
  ['Cumulative Earnings', '', '', 'Gains cumulés', '', '', 'ጠቅላላ ድምር ገቢ'],
  ['Current password', '', '', 'Mot de passe actuel', '', '', 'አሁን ያለው የይለፍ ቃል'],
  ['Daily Yield', '', '', 'Rendement quotidien', '', '', 'ዕለታዊ ትርፍ'],
  ['Download App', '', '', 'Télécharger l\'application', '', '', 'መተግበሪያውን አውርድ'],
  ['Download Statement', '', '', 'Télécharger le relevé', '', '', 'መግለጫውን አውርድ'],
  ['Expected Return', '', '', 'Rendement attendu', '', '', 'የሚጠበቅ ተመላሽ'],
  ['Forgot Password?', '', '', 'Mot de passe oublié ?', '', '', 'የይለፍ ቃል ረሱ?'],
  ['Gift box', '', '', 'Coffret cadeau', '', '', 'የስጦታ ሣጥን'],
  ['Gift Codes', '', '', 'Codes cadeaux', '', '', 'የስጦታ ኮዶች'],
  ['Invitation code', '', '', 'Code d\'invitation', '', '', 'የግብዣ ኮድ'],
  ['Invitation link', '', '', 'Lien d\'invitation', '', '', 'የግብዣ አገናኝ'],
  ['Loading statement…', '', '', 'Chargement du relevé…', '', '', 'መግለጫውን በመጫን ላይ…'],
  ['My Assets', '', '', 'Mes actifs', '', '', 'የእኔ ንብረቶች'],
  ['New password', '', '', 'Nouveau mot de passe', '', '', 'አዲስ የይለፍ ቃል'],
  ['Payout Wallet', '', '', 'Portefeuille de retrait', '', '', 'የክፍያ ቦርሳ'],
  ['Processing payment', '', '', 'Traitement du paiement', '', '', 'ክፍያ በመከናወን ላይ'],
  ['Receiving account', '', '', 'Compte de réception', '', '', 'ተቀባይ መለያ'],
  ['Recharge tasks', '', '', 'Tâches de recharge', '', '', 'የሂሳብ መሙላት ተግባራት'],
  ['REDEEM CODE', '', '', 'UTILISER LE CODE', '', '', 'ኮዱን ተጠቀም'],
  ['Referral earnings', '', '', 'Gains de parrainage', '', '', 'የግብዣ ገቢዎች'],
  ['Referral tasks', '', '', 'Tâches de parrainage', '', '', 'የግብዣ ተግባራት'],
  ['Resend code', '', '', 'Renvoyer le code', '', '', 'ኮዱን እንደገና ላክ'],
  ['Reset Password', '', '', 'Réinitialiser le mot de passe', '', '', 'የይለፍ ቃል ዳግም አስጀምር'],
  ['Resetting password…', '', '', 'Réinitialisation du mot de passe…', '', '', 'የይለፍ ቃል ዳግም በማስጀመር ላይ…'],
  ['Security Settings', '', '', 'Paramètres de sécurité', '', '', 'የደህንነት ቅንብሮች'],
  ['Send Code', '', '', 'Envoyer le code', '', '', 'ኮድ ላክ'],
  ['Support hours', '', '', 'Horaires de l\'assistance', '', '', 'የድጋፍ ሰዓቶች'],
  ['Switch wallet', '', '', 'Changer de portefeuille', '', '', 'ቦርሳ ቀይር'],
  ['Task Center', '', '', 'Centre des tâches', '', '', 'የተግባር ማዕከል'],
  ['Total Recharges', '', '', 'Total des recharges', '', '', 'ጠቅላላ ሂሳብ መሙላቶች'],
  ['Total Withdrawals', '', '', 'Total des retraits', '', '', 'ጠቅላላ ገንዘብ ማውጣቶች'],
  ['Verifying code…', '', '', 'Vérification du code…', '', '', 'ኮዱን በማረጋገጥ ላይ…'],
  ['View team', '', '', 'Voir l\'équipe', '', '', 'ቡድኑን ይመልከቱ'],
  ['Welcome back', '', '', 'Bon retour', '', '', 'እንኳን ደህና ተመለሱ'],
  ['WhatsApp Channel', '', '', 'Chaîne WhatsApp', '', '', 'የዋትስአፕ ቻናል'],
  ['Account holder name', '', '', 'Nom du titulaire du compte', '', '', 'የመለያ ባለቤት ስም'],
  ['Amount to request', '', '', 'Montant à demander', '', '', 'የሚጠየቅ መጠን'],
  ['Before you withdraw', '', '', 'Avant de retirer', '', '', 'ገንዘብ ከማውጣትዎ በፊት'],
  ['Choose your amount', '', '', 'Choisissez votre montant', '', '', 'መጠንዎን ይምረጡ'],
  ['Confirm new password', '', '', 'Confirmez le nouveau mot de passe', '', '', 'አዲሱን የይለፍ ቃል አረጋግጥ'],
  ['Confirm your password', '', '', 'Confirmez votre mot de passe', '', '', 'የይለፍ ቃልዎን ያረጋግጡ'],
  ['Copy invitation code', '', '', 'Copier le code d\'invitation', '', '', 'የግብዣ ኮድ ቅዳ'],
  ['Copy invitation link', '', '', 'Copier le lien d\'invitation', '', '', 'የግብዣ አገናኝ ቅዳ'],
  ['Create a password', '', '', 'Créez un mot de passe', '', '', 'የይለፍ ቃል ይፍጠሩ'],
  ['Create New Account', '', '', 'Créer un nouveau compte', '', '', 'አዲስ መለያ ይፍጠሩ'],
  ['Delete payout wallet', '', '', 'Supprimer le portefeuille de retrait', '', '', 'የክፍያ ቦርሳ ሰርዝ'],
  ['End of statement', '', '', 'Fin du relevé', '', '', 'የመግለጫው መጨረሻ'],
  ['Enter gift code', '', '', 'Code cadeau', '', '', 'የስጦታ ኮድ ያስገቡ'],
  ['Enter verification code', '', '', 'Saisissez le code de vérification', '', '', 'የማረጋገጫ ኮድ ያስገቡ'],
  ['Enter your amount', '', '', 'Saisissez votre montant', '', '', 'መጠንዎን ያስገቡ'],
  ['Enter your password', '', '', 'Saisissez votre mot de passe', '', '', 'የይለፍ ቃልዎን ያስገቡ'],
  ['Get payment amount', '', '', 'Obtenir le montant à payer', '', '', 'የክፍያ መጠን ያግኙ'],
  ['Minimum amount is', '', '', 'Le montant minimum est de', '', '', 'ዝቅተኛው መጠን'],
  ['No assets yet.', '', '', 'Aucun actif pour l\'instant.', '', '', 'እስካሁን ንብረት የለም።'],
  ['Pay with Card', '', '', 'Payer par carte', '', '', 'በካርድ ክፈል'],
  ['Redeem Gift Code', '', '', 'Utiliser un code cadeau', '', '', 'የስጦታ ኮድ ተጠቀም'],
  ['Reset your password', '', '', 'Réinitialisez votre mot de passe', '', '', 'የይለፍ ቃልዎን ዳግም ያስጀምሩ'],
  ['Submit USDT Payment', '', '', 'Envoyer le paiement USDT', '', '', 'የUSDT ክፍያ ላክ'],
  ['Total amount earned', '', '', 'Total des gains', '', '', 'ጠቅላላ የተገኘ መጠን'],
  ['Total Wallet Balance', '', '', 'Solde total du portefeuille', '', '', 'ጠቅላላ የቦርሳ ቀሪ ሂሳብ'],
  ['Transaction Hash (TXID)', '', '', 'Hash de transaction (TXID)', '', '', 'የግብይት ሃሽ (TXID)'],
  ['Wait for verification', '', '', 'Attendez la vérification', '', '', 'ማረጋገጫውን ይጠብቁ'],
  ['Approve on your phone', '', '', 'Validez sur votre téléphone', '', '', 'በስልክዎ ላይ ያጽድቁ'],
  ['Back to Log In', '', '', 'Retour à la connexion', '', '', 'ወደ መግቢያ ተመለስ'],
  ['Create your Choco account', '', '', 'Créez votre compte Choco', '', '', 'የፔትሮ መለያዎን ይፍጠሩ'],
  ['Earn from team progress', '', '', 'Gagnez grâce à la progression de l\'équipe', '', '', 'ከቡድን እድገት ያግኙ'],
  ['Enter invitation code (optional)', '', '', 'Saisissez le code d\'invitation (facultatif)', '', '', 'የግብዣ ኮድ ያስገቡ (አማራጭ)'],
  ['Enter your phone number', '', '', 'Saisissez votre numéro de téléphone', '', '', 'ስልክ ቁጥርዎን ያስገቡ'],
  ['Follow the payment status', '', '', 'Suivez l\'état du paiement', '', '', 'የክፍያውን ሁኔታ ይከታተሉ'],
  ['Get your payment amount', '', '', 'Obtenez votre montant à payer', '', '', 'የክፍያ መጠንዎን ያግኙ'],
  ['Giftcode redeemed successfully ✓', '', '', 'Code cadeau utilisé avec succès ✓', '', '', 'የስጦታ ኮዱ በተሳካ ሁኔታ ተጠቅሟል ✓'],
  ['How card payments work', '', '', 'Comment fonctionnent les paiements par carte', '', '', 'የካርድ ክፍያ እንዴት እንደሚሰራ'],
  ['How to add funds', '', '', 'Comment ajouter des fonds', '', '', 'ገንዘብ እንዴት እንደሚጨምሩ'],
  ['How USDT recharges work', '', '', 'Comment fonctionnent les recharges USDT', '', '', 'የUSDT ሂሳብ መሙላት እንዴት እንደሚሰራ'],
  ['Paste your transaction hash', '', '', 'Collez votre hash de transaction', '', '', 'የግብይት ሃሽዎን ይለጥፉ'],
  ['Return to the app', '', '', 'Retourner à l\'application', '', '', 'ወደ መተግበሪያው ይመለሱ'],
  ['Select network or bank', '', '', 'Choisissez un réseau ou une banque', '', '', 'አውታረ መረብ ወይም ባንክ ይምረጡ'],
  ['Send exactly that amount', '', '', 'Envoyez exactement ce montant', '', '', 'በትክክል ያንን መጠን ይላኩ'],
  ['Send exactly this amount', '', '', 'Envoyez exactement ce montant', '', '', 'በትክክል ይህን መጠን ይላኩ'],
  ['Show or hide earnings', '', '', 'Afficher ou masquer les gains', '', '', 'ገቢዎችን አሳይ ወይም ደብቅ'],
  ['Could not load your assets.', '', '', 'Impossible de charger vos actifs.', '', '', 'ንብረቶችዎን መጫን አልተቻለም።'],
  ['Enter the transaction hash (TXID)', '', '', 'Saisissez le hash de transaction (TXID)', '', '', 'የግብይት ሃሹን (TXID) ያስገቡ'],
  ['Insufficient balance, redirecting to recharge…', '', '', 'Solde insuffisant, redirection vers la recharge…', '', '', 'ቀሪ ሂሳብዎ በቂ አይደለም፣ ወደ ሂሳብ መሙላት በመሄድ ላይ…'],
  ['No transactions in this category.', '', '', 'Aucune transaction dans cette catégorie.', '', '', 'በዚህ ምድብ ውስጥ ግብይት የለም።'],
  ['Password reset. Please log in.', '', '', 'Mot de passe réinitialisé. Veuillez vous connecter.', '', '', 'የይለፍ ቃል ዳግም ተጀምሯል። እባክዎ ይግቡ።'],
  ['Please enter a gift code', '', '', 'Veuillez saisir un code cadeau', '', '', 'እባክዎ የስጦታ ኮድ ያስገቡ'],
  ['Review this asset before investing.', '', '', 'Consultez cet actif avant d\'investir.', '', '', 'ኢንቨስት ከማድረግዎ በፊት ይህን ንብረት ይመልከቱ።'],
  ['Showing your most recent transactions', '', '', 'Vos transactions les plus récentes', '', '', 'የቅርብ ጊዜ ግብይቶችዎን በማሳየት ላይ'],
  ['Tap Get payment amount first', '', '', 'Touchez d\'abord « Obtenir le montant à payer »', '', '', 'መጀመሪያ «የክፍያ መጠን ያግኙ» ን ይንኩ'],
  ['To this address (TRC20 only)', '', '', 'À cette adresse (TRC20 uniquement)', '', '', 'ወደ ይህ አድራሻ (TRC20 ብቻ)'],
  ['Create your account to get started.', '', '', 'Créez votre compte pour commencer.', '', '', 'ለመጀመር መለያዎን ይፍጠሩ።'],
  ['Enter a valid bank account number.', '', '', 'Saisissez un numéro de compte bancaire valide.', '', '', 'ትክክለኛ የባንክ ሂሳብ ቁጥር ያስገቡ።'],
  ['Pay on the secure card page', '', '', 'Payez sur la page de carte sécurisée', '', '', 'በአስተማማኝ የካርድ ገጽ ላይ ይክፈሉ'],
  ['Payment completed! Credited to your balance.', '', '', 'Paiement effectué ! Votre solde a été crédité.', '', '', 'ክፍያው ተጠናቋል! ቀሪ ሂሳብዎ ላይ ተጨምሯል።'],
  ['Card payment completed! Credited to your balance.', '', '', 'Paiement par carte effectué ! Votre solde a été crédité.', '', '', 'የካርድ ክፍያው ተጠናቋል! ቀሪ ሂሳብዎ ላይ ተጨምሯል።'],
  ['Enter the amount you want to add', '', '', 'Saisissez le montant que vous souhaitez ajouter', '', '', 'ለመጨመር የሚፈልጉትን መጠን ያስገቡ'],
  ['Please add a payout wallet before withdrawing.', '', '', 'Veuillez ajouter un portefeuille de retrait avant de retirer.', '', '', 'ገንዘብ ከማውጣትዎ በፊት እባክዎ የክፍያ ቦርሳ ይጨምሩ።'],
  ['Already installed, or your browser doesn\'t support installing', '', '', 'Déjà installée, ou votre navigateur ne permet pas l\'installation', '', '', 'አስቀድሞ ተጭኗል፣ ወይም አሳሽዎ መጫንን አይደግፍም'],
  ['Could not complete that action. Please try again.', '', '', 'Impossible d\'effectuer cette action. Veuillez réessayer.', '', '', 'ያንን ተግባር ማጠናቀቅ አልተቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['Enter the 6-digit code sent to your phone.', '', '', 'Saisissez le code à 6 chiffres envoyé sur votre téléphone.', '', '', 'ወደ ስልክዎ የተላከውን ባለ 6 አሃዝ ኮድ ያስገቡ።'],
  ['Enter the USDT amount you want to send', '', '', 'Saisissez le montant en USDT que vous souhaitez envoyer', '', '', 'ለመላክ የሚፈልጉትን የUSDT መጠን ያስገቡ'],
  ['Log in to your Choco account to continue.', '', '', 'Connectez-vous à votre compte Choco pour continuer.', '', '', 'ለመቀጠል ወደ ፔትሮ መለያዎ ይግቡ።'],
  ['No investments yet. Browse Assets to get started.', '', '', 'Aucun investissement pour l\'instant. Parcourez les actifs pour commencer.', '', '', 'እስካሁን ኢንቨስትመንት የለም። ለመጀመር ንብረቶችን ይመልከቱ።'],
  ['Please sign in again to download your statement.', '', '', 'Veuillez vous reconnecter pour télécharger votre relevé.', '', '', 'መግለጫዎን ለማውረድ እባክዎ እንደገና ይግቡ።'],
  ['Could not verify your login session. Please try again.', '', '', 'Impossible de vérifier votre session. Veuillez réessayer.', '', '', 'የመግቢያ ክፍለ ጊዜዎን ማረጋገጥ አልተቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['Your balance updates automatically once the payment is confirmed.', '', '', 'Votre solde se met à jour automatiquement dès que le paiement est confirmé.', '', '', 'ክፍያው ከተረጋገጠ በኋላ ቀሪ ሂሳብዎ በራስ-ሰር ይሻሻላል።'],
  ['Check in daily to receive rewards and grow your earnings!', '', '', 'Pointez chaque jour pour recevoir des récompenses et faire grandir vos gains !', '', '', 'ሽልማቶችን ለመቀበል እና ገቢዎን ለማሳደግ በየቀኑ ተመዝግበው ይግቡ!'],
  ['Could not open your account. Please try logging in again.', '', '', 'Impossible d\'ouvrir votre compte. Veuillez vous reconnecter.', '', '', 'መለያዎን መክፈት አልተቻለም። እባክዎ እንደገና ለመግባት ይሞክሩ።'],
  ['Follow the steps below to regain access to your account.', '', '', 'Suivez les étapes ci-dessous pour retrouver l\'accès à votre compte.', '', '', 'መለያዎን መልሰው ለማግኘት ከታች ያሉትን ደረጃዎች ይከተሉ።'],
  ['Verification code sent. It can take a moment to arrive.', '', '', 'Code de vérification envoyé. Son arrivée peut prendre un instant.', '', '', 'የማረጋገጫ ኮድ ተልኳል። ለመድረስ ትንሽ ጊዜ ሊወስድ ይችላል።'],
  ['Could not reach the server. Check your connection and try again.', '', '', 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.', '', '', 'አገልጋዩን ማግኘት አልተቻለም። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።'],
  ['Send every digit, exactly. A different amount cannot be credited automatically.', '', '', 'Envoyez chaque chiffre à l\'identique. Un montant différent ne peut pas être crédité automatiquement.', '', '', 'እያንዳንዱን አሃዝ በትክክል ይላኩ። የተለየ መጠን በራስ-ሰር ሊመዘገብ አይችልም።'],
  ['Support group is not set up yet. Please try again later.', '', '', 'Le groupe d\'assistance n\'est pas encore configuré. Veuillez réessayer plus tard.', '', '', 'የድጋፍ ቡድን እስካሁን አልተዘጋጀም። እባክዎ ቆይተው እንደገና ይሞክሩ።'],
  ['Enter a valid gift code to add its reward to your balance.', '', '', 'Saisissez un code cadeau valide pour ajouter sa récompense à votre solde.', '', '', 'ሽልማቱን ወደ ቀሪ ሂሳብዎ ለመጨመር ትክክለኛ የስጦታ ኮድ ያስገቡ።'],
  ['TRC20 (Tron) network only — any other network permanently loses the funds.', '', '', 'Réseau TRC20 (Tron) uniquement — tout autre réseau entraîne la perte définitive des fonds.', '', '', 'TRC20 (ትሮን) አውታረ መረብ ብቻ — ሌላ ማንኛውም አውታረ መረብ ገንዘቡን እስከመጨረሻው ያጠፋል።'],
  ['Could not load the sign-in service. Check your connection, then reload the app.', '', '', 'Impossible de charger le service de connexion. Vérifiez votre connexion, puis rechargez l\'application.', '', '', 'የመግቢያ አገልግሎቱን መጫን አልተቻለም። ግንኙነትዎን ያረጋግጡና መተግበሪያውን እንደገና ይጫኑ።'],
  ['Tap Pay with Card and enter your card details on MarzPay\'s own payment page.', '', '', 'Touchez « Payer par carte » et saisissez les informations de votre carte sur la page de paiement de MarzPay.', '', '', '«በካርድ ክፈል» ን ይንኩና የካርድ ዝርዝሮችዎን በMarzPay የራሱ የክፍያ ገጽ ላይ ያስገቡ።'],
  ['Tap Confirm Recharge, then approve the payment prompt using your mobile money PIN on your phone.', '', '', 'Touchez « Confirmer la recharge », puis validez la demande de paiement avec le code PIN de votre Mobile Money sur votre téléphone.', '', '', '«ሂሳብ መሙላቱን አረጋግጥ» ን ይንኩና በስልክዎ ላይ የሞባይል ገንዘብ ፒንዎን በመጠቀም የክፍያ ጥያቄውን ያጽድቁ።'],
  ['Your trade password is your 6-digit PIN used to confirm cash outs and other sensitive actions.', '', '', 'Votre mot de passe de transaction est le code à 6 chiffres qui confirme vos retraits et autres opérations sensibles.', '', '', 'የግብይት የይለፍ ቃልዎ ገንዘብ ማውጣትንና ሌሎች ወሳኝ ተግባራትን ለማረጋገጥ የሚጠቀሙበት ባለ 6 አሃዝ ፒን ነው።'],
  ['Referral tasks unlock only after your direct Level 1 referral recharges. Every completed task is claimable once.', '', '', 'Les tâches de parrainage ne se débloquent qu\'après la recharge de votre filleul direct de niveau 1. Chaque tâche terminée ne peut être réclamée qu\'une fois.', '', '', 'የግብዣ ተግባራት የሚከፈቱት የእርስዎ ቀጥተኛ ደረጃ 1 ግብዣ ሂሳብ ከሞላ በኋላ ብቻ ነው። እያንዳንዱ የተጠናቀቀ ተግባር አንድ ጊዜ ብቻ መጠየቅ ይቻላል።'],
  ['Follow the payout in Transaction Statement → Withdrawals. Wait for a pending request to finish before submitting another.', '', '', 'Suivez le retrait dans Historique du solde → Retraits. Attendez qu\'une demande en attente soit terminée avant d\'en envoyer une autre.', '', '', 'ክፍያውን በ«የግብይት መግለጫ → ገንዘብ ማውጣቶች» ውስጥ ይከታተሉ። ሌላ ከመላክዎ በፊት በመጠባበቅ ላይ ያለው ጥያቄ እስኪጠናቀቅ ይጠብቁ።'],
  ['Most payments confirm within a minute, automatically. If yours is still pending, reopen Transaction Statement later to check.', '', '', 'La plupart des paiements sont confirmés en moins d\'une minute, automatiquement. Si le vôtre est encore en attente, rouvrez l\'Historique du solde plus tard pour vérifier.', '', '', 'አብዛኞቹ ክፍያዎች በራስ-ሰር በአንድ ደቂቃ ውስጥ ይረጋገጣሉ። የእርስዎ አሁንም በመጠባበቅ ላይ ከሆነ ለመፈተሽ ቆይተው «የግብይት መግለጫ» ን እንደገና ይክፈቱ።'],
  ['On the TRC20 (Tron) network only, to the address shown. Then copy the TXID from your wallet app, paste it here and tap Submit.', '', '', 'Uniquement sur le réseau TRC20 (Tron), vers l\'adresse indiquée. Copiez ensuite le TXID depuis votre application de portefeuille, collez-le ici et touchez « Envoyer ».', '', '', 'በTRC20 (ትሮን) አውታረ መረብ ብቻ፣ ወደሚታየው አድራሻ። ከዚያ TXID ን ከቦርሳ መተግበሪያዎ ቅዱና እዚህ ለጥፈው «ላክ» ን ይንኩ።'],
  ['Return', '', '', 'Retour', '', '', 'ተመላሽ'],
  ['Finished', '', '', 'Terminé', '', '', 'ተጠናቋል'],
  ['Team recharge', '', '', 'Recharge de l\'équipe', '', '', 'የቡድን ሂሳብ መሙላት'],
  ['Level 1 active referrals', '', '', 'Filleuls actifs de niveau 1', '', '', 'ደረጃ 1 ንቁ ግብዣዎች'],
  ['Bind bank card', '', '', 'Lier une carte bancaire', '', '', 'የባንክ ካርድ አስር'],
  ['Redeem Gift', '', '', 'Utiliser un cadeau', '', '', 'ስጦታ ተጠቀም'],
  ['About Us', '', '', 'À propos', '', '', 'ስለ እኛ'],
  ['Mobile Money', '', '', '', '', '', 'የሞባይል ገንዘብ'],
  ['USDT (TRC20)', '', '', '', '', '', '='],
  ['Wait for confirmation. This checks itself automatically. If money leaves your phone but the balance has not updated, keep the transaction reference and contact Customer Support.', '', '', 'Attendez la confirmation. Elle se vérifie automatiquement. Si l\'argent a quitté votre téléphone mais que le solde n\'est pas à jour, conservez la référence de la transaction et contactez le service client.', '', '', 'ማረጋገጫውን ይጠብቁ። ይህ በራሱ ይፈተሻል። ገንዘቡ ከስልክዎ ወጥቶ ቀሪ ሂሳብዎ ካልተሻሻለ የግብይቱን ማመሳከሪያ ያስቀምጡና የደንበኞች አገልግሎትን ያነጋግሩ።'],
  ['Manage Wallets', '', '', 'Gérer les portefeuilles', '', '', 'ቦርሳዎችን አስተዳድር'],
  ['Check the name and bank account number above. Your payout goes to this linked wallet.', '', '', 'Vérifiez le nom et le numéro de compte bancaire ci-dessus. Votre retrait est versé sur ce portefeuille lié.', '', '', 'ከላይ ያለውን ስም እና የባንክ ሂሳብ ቁጥር ያረጋግጡ። ክፍያዎ ወደዚህ የተያያዘ ቦርሳ ይሄዳል።'],
  ['+ Add another wallet', '', '', '+ Ajouter un autre portefeuille', '', '', '+ ሌላ ቦርሳ ጨምር'],
  ['Phone number', '', '', 'Numéro de téléphone', '', '', 'ስልክ ቁጥር'],
  ['Reward', '', '', 'Récompense', '', '', 'ሽልማት'],
  ['Welcome Bonus', '', '', 'Bonus de bienvenue', '', '', 'የእንኳን ደህና መጡ ጉርሻ'],
  ['Referral Commission', '', '', 'Commission de parrainage', '', '', 'የግብዣ ኮሚሽን'],
  ['Daily Income', '', '', 'Revenu quotidien', '', '', 'ዕለታዊ ገቢ'],
  ['Inactive', '', '', 'Inactif', '', '', 'ንቁ ያልሆነ'],
  ['If the prompt does not come up, dial *165# (MTN) or *185# (Airtel) on that phone to find and approve the pending payment yourself.', '', '', 'Si la demande n\'apparaît pas, composez *165# (MTN) ou *185# (Airtel) sur ce téléphone pour retrouver et valider vous-même le paiement en attente.', '', '', 'ጥያቄው ካልመጣ፣ በዚያ ስልክ ላይ *165# (MTN) ወይም *185# (Airtel) ይደውሉና በመጠባበቅ ላይ ያለውን ክፍያ እራስዎ ይፈልጉና ያጽድቁ።'],
  ['Too many requests. Slow down.', '', '', 'Trop de requêtes. Ralentissez.', '', '', 'ብዙ ጥያቄዎች። እባክዎ ይቀንሱ።'],
  ['Too many requests from this network. Slow down.', '', '', 'Trop de requêtes depuis ce réseau. Ralentissez.', '', '', 'ከዚህ አውታረ መረብ ብዙ ጥያቄዎች። እባክዎ ይቀንሱ።'],
  ['Too many requests.', '', '', 'Trop de requêtes.', '', '', 'ብዙ ጥያቄዎች።'],
  ['Too many attempts. Try again in a minute.', '', '', 'Trop de tentatives. Réessayez dans une minute.', '', '', 'ብዙ ሙከራዎች። ከአንድ ደቂቃ በኋላ እንደገና ይሞክሩ።'],
  ['Session service unavailable. Try again.', '', '', 'Service de session indisponible. Réessayez.', '', '', 'የክፍለ ጊዜ አገልግሎት አይገኝም። እንደገና ይሞክሩ።'],
  ['Too many requests. Please wait a moment and try again.', '', '', 'Trop de requêtes. Patientez un instant puis réessayez.', '', '', 'ብዙ ጥያቄዎች። እባክዎ ትንሽ ይጠብቁና እንደገና ይሞክሩ።'],
  ['We could not check your sign-in just now. Please try again in a moment.', '', '', 'Nous n\'avons pas pu vérifier votre connexion à l\'instant. Veuillez réessayer dans un moment.', '', '', 'አሁን መግባትዎን ማረጋገጥ አልቻልንም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['This address does not serve the app. Please open the correct Choco link.', '', '', 'Cette adresse ne sert pas l\'application. Veuillez ouvrir le bon lien Choco.', '', '', 'ይህ አድራሻ መተግበሪያውን አያገለግልም። እባክዎ ትክክለኛውን የፔትሮ አገናኝ ይክፈቱ።'],
  ['Unauthorized', '', '', 'Non autorisé', '', '', 'ፈቃድ የለም'],
  ['Account suspended. Contact customer service.', '', '', 'Compte suspendu. Contactez le service client.', '', '', 'መለያው ታግዷል። የደንበኞች አገልግሎትን ያነጋግሩ።'],
  ['Could not load your team', '', '', 'Impossible de charger votre équipe', '', '', 'ቡድንዎን መጫን አልተቻለም'],
  ['User not found', '', '', 'Utilisateur introuvable', '', '', 'ተጠቃሚው አልተገኘም'],
  ['Could not load team stats', '', '', 'Impossible de charger les statistiques de l\'équipe', '', '', 'የቡድን ስታቲስቲክስን መጫን አልተቻለም'],
  ['Please sign in again', '', '', 'Veuillez vous reconnecter', '', '', 'እባክዎ እንደገና ይግቡ'],
  ['Unknown task category', '', '', 'Catégorie de tâche inconnue', '', '', 'ያልታወቀ የተግባር ምድብ'],
  ['Unknown milestone', '', '', 'Palier inconnu', '', '', 'ያልታወቀ ደረጃ'],
  ['Your progress changed just now. Please try again.', '', '', 'Votre progression vient de changer. Veuillez réessayer.', '', '', 'እድገትዎ አሁን ተለውጧል። እባክዎ እንደገና ይሞክሩ።'],
  ['Already claimed', '', '', 'Déjà réclamé', '', '', 'አስቀድሞ ተጠይቋል'],
  ['Could not claim that reward right now', '', '', 'Impossible de réclamer cette récompense pour le moment', '', '', 'አሁን ያንን ሽልማት መጠየቅ አልተቻለም'],
  ['Sign in with your Choco phone account.', '', '', 'Connectez-vous avec votre compte téléphone Choco.', '', '', 'በፔትሮ የስልክ መለያዎ ይግቡ።'],
  ['Could not create your profile', '', '', 'Impossible de créer votre profil', '', '', 'መገለጫዎን መፍጠር አልተቻለም'],
  ['That referral code does not exist.', '', '', 'Ce code de parrainage n\'existe pas.', '', '', 'ያ የግብዣ ኮድ የለም።'],
  ['You cannot use your own referral code.', '', '', 'Vous ne pouvez pas utiliser votre propre code de parrainage.', '', '', 'የራስዎን የግብዣ ኮድ መጠቀም አይችሉም።'],
  ['That referral code is no longer active.', '', '', 'Ce code de parrainage n\'est plus actif.', '', '', 'ያ የግብዣ ኮድ ከአሁን በኋላ ንቁ አይደለም።'],
  ['This referral code is unavailable. Ask for a Côte d\'Ivoire referral code.', '', '', 'Ce code de parrainage n\'est pas disponible. Demandez un code de parrainage de Côte d\'Ivoire.', '', '', 'ይህ የግብዣ ኮድ አይገኝም። የኢትዮጵያ የግብዣ ኮድ ይጠይቁ።'],
  ['Verification codes are turned off right now.', '', '', 'Les codes de vérification sont désactivés pour le moment.', '', '', 'የማረጋገጫ ኮዶች አሁን ጠፍተዋል።'],
  ['Your account has no valid phone number on file. Contact support.', '', '', 'Votre compte n\'a aucun numéro de téléphone valide enregistré. Contactez l\'assistance.', '', '', 'በመለያዎ ላይ ትክክለኛ ስልክ ቁጥር የለም። ድጋፍን ያነጋግሩ።'],
  ['An account with this phone number already exists.', '', '', 'Un compte avec ce numéro de téléphone existe déjà.', '', '', 'በዚህ ስልክ ቁጥር መለያ አስቀድሞ አለ።'],
  ['No account found with this phone number.', '', '', 'Aucun compte trouvé avec ce numéro de téléphone.', '', '', 'በዚህ ስልክ ቁጥር ምንም መለያ አልተገኘም።'],
  ['SMS verification is not available right now. Try again later.', '', '', 'La vérification par SMS n\'est pas disponible pour le moment. Réessayez plus tard.', '', '', 'የኤስኤምኤስ ማረጋገጫ አሁን አይገኝም። ቆይተው እንደገና ይሞክሩ።'],
  ['Too many verification codes requested for this number today. Try again tomorrow.', '', '', 'Trop de codes de vérification demandés pour ce numéro aujourd\'hui. Réessayez demain.', '', '', 'ለዚህ ቁጥር ዛሬ ብዙ የማረጋገጫ ኮዶች ተጠይቀዋል። ነገ እንደገና ይሞክሩ።'],
  ['We could not send the code just now. Please try again in a moment.', '', '', 'Nous n\'avons pas pu envoyer le code à l\'instant. Veuillez réessayer dans un moment.', '', '', 'አሁን ኮዱን መላክ አልቻልንም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Enter the 6-digit verification code.', '', '', 'Saisissez le code de vérification à 6 chiffres.', '', '', 'ባለ 6 አሃዝ የማረጋገጫ ኮዱን ያስገቡ።'],
  ['Invalid or expired code. Request a new one.', '', '', 'Code invalide ou expiré. Demandez-en un nouveau.', '', '', 'ልክ ያልሆነ ወይም ጊዜው ያለፈበት ኮድ። አዲስ ይጠይቁ።'],
  ['This code has already been used.', '', '', 'Ce code a déjà été utilisé.', '', '', 'ይህ ኮድ አስቀድሞ ጥቅም ላይ ውሏል።'],
  ['This code has expired. Request a new one.', '', '', 'Ce code a expiré. Demandez-en un nouveau.', '', '', 'የዚህ ኮድ ጊዜ አልፏል። አዲስ ይጠይቁ።'],
  ['Too many incorrect attempts. Request a new code.', '', '', 'Trop de tentatives incorrectes. Demandez un nouveau code.', '', '', 'ብዙ የተሳሳቱ ሙከራዎች። አዲስ ኮድ ይጠይቁ።'],
  ['Code unavailable. Request a new code.', '', '', 'Code indisponible. Demandez un nouveau code.', '', '', 'ኮዱ አይገኝም። አዲስ ኮድ ይጠይቁ።'],
  ['Incorrect code.', '', '', 'Code incorrect.', '', '', 'የተሳሳተ ኮድ።'],
  ['Verification changed. Please try again.', '', '', 'La vérification a changé. Veuillez réessayer.', '', '', 'ማረጋገጫው ተለውጧል። እባክዎ እንደገና ይሞክሩ።'],
  ['Could not verify the code right now', '', '', 'Impossible de vérifier le code pour le moment', '', '', 'አሁን ኮዱን ማረጋገጥ አልተቻለም'],
  ['Please verify your phone number first.', '', '', 'Veuillez d\'abord vérifier votre numéro de téléphone.', '', '', 'እባክዎ መጀመሪያ ስልክ ቁጥርዎን ያረጋግጡ።'],
  ['Password reset. You can now sign in.', '', '', 'Mot de passe réinitialisé. Vous pouvez maintenant vous connecter.', '', '', 'የይለፍ ቃል ዳግም ተጀምሯል። አሁን መግባት ይችላሉ።'],
  ['Could not reset your password right now', '', '', 'Impossible de réinitialiser votre mot de passe pour le moment', '', '', 'አሁን የይለፍ ቃልዎን ዳግም ማስጀመር አልተቻለም'],
  ['Could not complete your registration right now', '', '', 'Impossible de finaliser votre inscription pour le moment', '', '', 'አሁን ምዝገባዎን ማጠናቀቅ አልተቻለም'],
  ['Please finish signing up and verify your phone.', '', '', 'Veuillez terminer votre inscription et vérifier votre téléphone.', '', '', 'እባክዎ ምዝገባዎን ያጠናቅቁና ስልክዎን ያረጋግጡ።'],
  ['Already checked in today. Come back after midnight.', '', '', 'Vous avez déjà pointé aujourd\'hui. Revenez après minuit.', '', '', 'ዛሬ አስቀድመው ተመዝግበዋል። ከእኩለ ሌሊት በኋላ ተመልሰው ይምጡ።'],
  ['Check-in failed', '', '', 'Échec du pointage', '', '', 'ተመዝግቦ መግባት አልተሳካም'],
  ['Could not load the turntable', '', '', 'Impossible de charger la roue', '', '', 'የዕድል መንኮራኩሩን መጫን አልተቻለም'],
  ['The turntable is not available right now.', '', '', 'La roue n\'est pas disponible pour le moment.', '', '', 'የዕድል መንኮራኩሩ አሁን አይገኝም።'],
  ['That spin was already used. Come back after midnight for your free daily spin.', '', '', 'Ce tour a déjà été utilisé. Revenez après minuit pour votre tour gratuit du jour.', '', '', 'ያ ዙር አስቀድሞ ጥቅም ላይ ውሏል። ለነጻ ዕለታዊ ዙርዎ ከእኩለ ሌሊት በኋላ ተመልሰው ይምጡ።'],
  ['No spins left. Come back after midnight for your free daily spin.', '', '', 'Plus aucun tour. Revenez après minuit pour votre tour gratuit du jour.', '', '', 'ምንም ዙር የለም። ለነጻ ዕለታዊ ዙርዎ ከእኩለ ሌሊት በኋላ ተመልሰው ይምጡ።'],
  ['That spin was already used.', '', '', 'Ce tour a déjà été utilisé.', '', '', 'ያ ዙር አስቀድሞ ጥቅም ላይ ውሏል።'],
  ['The spin could not be completed. Your balance is unchanged.', '', '', 'Le tour n\'a pas pu être terminé. Votre solde est inchangé.', '', '', 'ዙሩን ማጠናቀቅ አልተቻለም። ቀሪ ሂሳብዎ አልተቀየረም።'],
  ['Unknown product', '', '', 'Produit inconnu', '', '', 'ያልታወቀ ምርት'],
  ['This product is not open right now.', '', '', 'Ce produit n\'est pas ouvert pour le moment.', '', '', 'ይህ ምርት አሁን ክፍት አይደለም።'],
  ['Invalid amount', '', '', 'Montant invalide', '', '', 'ልክ ያልሆነ መጠን'],
  ['This account is currently being processed. Try again shortly.', '', '', 'Ce compte est en cours de traitement. Réessayez sous peu.', '', '', 'ይህ መለያ በአሁኑ ጊዜ በመከናወን ላይ ነው። ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Finish signing up before topping up.', '', '', 'Terminez votre inscription avant de recharger.', '', '', 'ሂሳብ ከመሙላትዎ በፊት ምዝገባዎን ያጠናቅቁ።'],
  ['Finish signing up before recharging.', '', '', 'Terminez votre inscription avant de recharger.', '', '', 'ሂሳብ ከመሙላትዎ በፊት ምዝገባዎን ያጠናቅቁ።'],
  ['A recharge is already being processed. Please wait a moment.', '', '', 'Une recharge est déjà en cours de traitement. Veuillez patienter un instant.', '', '', 'ሂሳብ መሙላት አስቀድሞ በመከናወን ላይ ነው። እባክዎ ትንሽ ይጠብቁ።'],
  ['Payment initiated. Check your phone.', '', '', 'Paiement lancé. Vérifiez votre téléphone.', '', '', 'ክፍያው ተጀምሯል። ስልክዎን ይመልከቱ።'],
  ['USDT recharges are not available right now.', '', '', 'Les recharges USDT ne sont pas disponibles pour le moment.', '', '', 'የUSDT ሂሳብ መሙላት አሁን አይገኝም።'],
  ['USDT recharges are not configured yet. Please try again later.', '', '', 'Les recharges USDT ne sont pas encore configurées. Veuillez réessayer plus tard.', '', '', 'የUSDT ሂሳብ መሙላት እስካሁን አልተዘጋጀም። እባክዎ ቆይተው እንደገና ይሞክሩ።'],
  ['Enter a valid USDT amount', '', '', 'Saisissez un montant USDT valide', '', '', 'ትክክለኛ የUSDT መጠን ያስገቡ'],
  ['Please wait a moment.', '', '', 'Veuillez patienter un instant.', '', '', 'እባክዎ ትንሽ ይጠብቁ።'],
  ['You already have open USDT requests. Use one of them, or wait for it to expire.', '', '', 'Vous avez déjà des demandes USDT ouvertes. Utilisez-en une, ou attendez qu\'elle expire.', '', '', 'አስቀድሞ ክፍት የUSDT ጥያቄዎች አሉዎት። አንዱን ይጠቀሙ ወይም እስኪያበቃ ይጠብቁ።'],
  ['Could not reserve an amount right now. Please try again in a moment.', '', '', 'Impossible de réserver un montant pour le moment. Veuillez réessayer dans un instant.', '', '', 'አሁን መጠን ማስያዝ አልተቻለም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Could not create your payment request. Please try again.', '', '', 'Impossible de créer votre demande de paiement. Veuillez réessayer.', '', '', 'የክፍያ ጥያቄዎን መፍጠር አልተቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['Start a new USDT recharge to get your exact payment amount first.', '', '', 'Lancez d\'abord une nouvelle recharge USDT pour obtenir votre montant exact à payer.', '', '', 'መጀመሪያ ትክክለኛውን የክፍያ መጠንዎን ለማግኘት አዲስ የUSDT ሂሳብ መሙላት ይጀምሩ።'],
  ['Payment request not found. Start a new USDT recharge.', '', '', 'Demande de paiement introuvable. Lancez une nouvelle recharge USDT.', '', '', 'የክፍያ ጥያቄው አልተገኘም። አዲስ የUSDT ሂሳብ መሙላት ይጀምሩ።'],
  ['Enter a valid transaction hash (TXID)', '', '', 'Saisissez un hash de transaction (TXID) valide', '', '', 'ትክክለኛ የግብይት ሃሽ (TXID) ያስገቡ'],
  ['A transaction was already submitted for this payment request.', '', '', 'Une transaction a déjà été envoyée pour cette demande de paiement.', '', '', 'ለዚህ የክፍያ ጥያቄ ግብይት አስቀድሞ ተልኳል።'],
  ['A recharge is already being submitted. Please wait a moment.', '', '', 'Une recharge est déjà en cours d\'envoi. Veuillez patienter un instant.', '', '', 'ሂሳብ መሙላት አስቀድሞ በመላክ ላይ ነው። እባክዎ ትንሽ ይጠብቁ።'],
  ['This transaction was already credited.', '', '', 'Cette transaction a déjà été créditée.', '', '', 'ይህ ግብይት አስቀድሞ ተመዝግቧል።'],
  ['This transaction hash has already been used.', '', '', 'Ce hash de transaction a déjà été utilisé.', '', '', 'ይህ የግብይት ሃሽ አስቀድሞ ጥቅም ላይ ውሏል።'],
  ['This transaction was already submitted and is being verified.', '', '', 'Cette transaction a déjà été envoyée et est en cours de vérification.', '', '', 'ይህ ግብይት አስቀድሞ ተልኮ በመረጋገጥ ላይ ነው።'],
  ['This transaction hash has already been submitted.', '', '', 'Ce hash de transaction a déjà été envoyé.', '', '', 'ይህ የግብይት ሃሽ አስቀድሞ ተልኳል።'],
  ['Payment completed! Credited to your wallet.', '', '', 'Paiement effectué ! Votre portefeuille a été crédité.', '', '', 'ክፍያው ተጠናቋል! ቦርሳዎ ላይ ተጨምሯል።'],
  ['Submitted. Verifying on-chain — this can take a minute.', '', '', 'Envoyé. Vérification sur la blockchain — cela peut prendre une minute.', '', '', 'ተልኳል። በብሎክቼይን ላይ በማረጋገጥ ላይ — አንድ ደቂቃ ሊወስድ ይችላል።'],
  ['Submitted. Verifying on-chain…', '', '', 'Envoyé. Vérification sur la blockchain…', '', '', 'ተልኳል። በብሎክቼይን ላይ በማረጋገጥ ላይ…'],
  ['Could not submit your recharge. Please try again.', '', '', 'Impossible d\'envoyer votre recharge. Veuillez réessayer.', '', '', 'ሂሳብ መሙላትዎን መላክ አልተቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['Could not submit your recharge', '', '', 'Impossible d\'envoyer votre recharge', '', '', 'ሂሳብ መሙላትዎን መላክ አልተቻለም'],
  ['Recharge not found', '', '', 'Recharge introuvable', '', '', 'ሂሳብ መሙላቱ አልተገኘም'],
  ['Could not check payment status', '', '', 'Impossible de vérifier l\'état du paiement', '', '', 'የክፍያውን ሁኔታ ማረጋገጥ አልተቻለም'],
  ['Card payments are not available right now.', '', '', 'Les paiements par carte ne sont pas disponibles pour le moment.', '', '', 'የካርድ ክፍያ አሁን አይገኝም።'],
  ['Could not start the card payment. Please try again.', '', '', 'Impossible de lancer le paiement par carte. Veuillez réessayer.', '', '', 'የካርድ ክፍያውን መጀመር አልተቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['Could not start the card payment', '', '', 'Impossible de lancer le paiement par carte', '', '', 'የካርድ ክፍያውን መጀመር አልተቻለም'],
  ['Card payment could not be started. Please try again.', '', '', 'Le paiement par carte n\'a pas pu être lancé. Veuillez réessayer.', '', '', 'የካርድ ክፍያው ሊጀመር አልቻለም። እባክዎ እንደገና ይሞክሩ።'],
  ['The card payment did not complete.', '', '', 'Le paiement par carte n\'a pas abouti.', '', '', 'የካርድ ክፍያው አልተጠናቀቀም።'],
  ['Could not get your payment amount', '', '', 'Impossible d\'obtenir votre montant à payer', '', '', 'የክፍያ መጠንዎን ማግኘት አልተቻለም'],
  ['Payment declined.', '', '', 'Paiement refusé.', '', '', 'ክፍያው ተቀባይነት አላገኘም።'],
  ['Account not found', '', '', 'Compte introuvable', '', '', 'መለያው አልተገኘም'],
  ['No Trade Password is set on this account.', '', '', 'Aucun mot de passe de transaction n\'est défini sur ce compte.', '', '', 'በዚህ መለያ ላይ የግብይት የይለፍ ቃል አልተዘጋጀም።'],
  ['A withdrawal is already being processed. Please wait a moment.', '', '', 'Un retrait est déjà en cours de traitement. Veuillez patienter un instant.', '', '', 'ገንዘብ ማውጣት አስቀድሞ በመከናወን ላይ ነው። እባክዎ ትንሽ ይጠብቁ።'],
  ['Bind a withdrawal account first.', '', '', 'Liez d\'abord un compte de retrait.', '', '', 'መጀመሪያ የገንዘብ ማውጫ መለያ ያስሩ።'],
  ['That withdrawal account isn\'t saved to your profile. Bind it first, then try again.', '', '', 'Ce compte de retrait n\'est pas enregistré sur votre profil. Liez-le d\'abord, puis réessayez.', '', '', 'ያ የገንዘብ ማውጫ መለያ በመገለጫዎ ላይ አልተቀመጠም። መጀመሪያ ያስሩት፣ ከዚያ እንደገና ይሞክሩ።'],
  ['Withdrawal requested, processing now', '', '', 'Retrait demandé, traitement en cours', '', '', 'ገንዘብ ማውጣት ተጠይቋል፣ አሁን በመከናወን ላይ ነው'],
  ['Your withdrawal request is being checked. Check Transaction Statement before submitting again.', '', '', 'Votre demande de retrait est en cours de vérification. Consultez l\'Historique du solde avant d\'en envoyer une autre.', '', '', 'የገንዘብ ማውጫ ጥያቄዎ በመመርመር ላይ ነው። እንደገና ከመላክዎ በፊት «የግብይት መግለጫ» ን ይመልከቱ።'],
  ['Withdrawal not found', '', '', 'Retrait introuvable', '', '', 'ገንዘብ ማውጣቱ አልተገኘም'],
  ['Could not process the payout. Please retry shortly.', '', '', 'Impossible de traiter le retrait. Veuillez réessayer sous peu.', '', '', 'ክፍያውን ማከናወን አልተቻለም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Fill in all fields', '', '', 'Remplissez tous les champs', '', '', 'ሁሉንም መስኮች ይሙሉ'],
  ['Enter a valid bank account number', '', '', 'Saisissez un numéro de compte bancaire valide', '', '', 'ትክክለኛ የባንክ ሂሳብ ቁጥር ያስገቡ'],
  ['That bank is not currently supported. Pick one from the list.', '', '', 'Cette banque n\'est pas prise en charge actuellement. Choisissez-en une dans la liste.', '', '', 'ያ ባንክ በአሁኑ ጊዜ አይደገፍም። ከዝርዝሩ አንዱን ይምረጡ።'],
  ['Please verify with the code sent to your phone first.', '', '', 'Veuillez d\'abord vérifier avec le code envoyé sur votre téléphone.', '', '', 'እባክዎ መጀመሪያ ወደ ስልክዎ በተላከው ኮድ ያረጋግጡ።'],
  ['Could not verify this account right now. Please try again in a moment.', '', '', 'Impossible de vérifier ce compte pour le moment. Veuillez réessayer dans un instant.', '', '', 'አሁን ይህን መለያ ማረጋገጥ አልተቻለም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['This account is already saved as a withdrawal account.', '', '', 'Ce compte est déjà enregistré comme compte de retrait.', '', '', 'ይህ መለያ አስቀድሞ እንደ ገንዘብ ማውጫ መለያ ተቀምጧል።'],
  ['Could not save the withdrawal account', '', '', 'Impossible d\'enregistrer le compte de retrait', '', '', 'የገንዘብ ማውጫ መለያውን ማስቀመጥ አልተቻለም'],
  ['Could not load withdrawal accounts', '', '', 'Impossible de charger les comptes de retrait', '', '', 'የገንዘብ ማውጫ መለያዎችን መጫን አልተቻለም'],
  ['Could not remove the withdrawal account', '', '', 'Impossible de supprimer le compte de retrait', '', '', 'የገንዘብ ማውጫ መለያውን ማስወገድ አልተቻለም'],
  ['New trade password must be 6 digits.', '', '', 'Le nouveau mot de passe de transaction doit comporter 6 chiffres.', '', '', 'አዲሱ የግብይት የይለፍ ቃል 6 አሃዞች መሆን አለበት።'],
  ['That PIN is too easy to guess. Choose 6 digits that are not all the same.', '', '', 'Ce code PIN est trop facile à deviner. Choisissez 6 chiffres qui ne sont pas tous identiques.', '', '', 'ያ ፒን ለመገመት በጣም ቀላል ነው። ሁሉም ተመሳሳይ ያልሆኑ 6 አሃዞችን ይምረጡ።'],
  ['Could not change your PIN', '', '', 'Impossible de modifier votre code PIN', '', '', 'ፒንዎን መቀየር አልተቻለም'],
  ['Enter a gift code', '', '', 'Saisissez un code cadeau', '', '', 'የስጦታ ኮድ ያስገቡ'],
  ['Wrong treasure chest password', '', '', 'Mot de passe du coffre au trésor incorrect', '', '', 'የተሳሳተ የሀብት ሣጥን የይለፍ ቃል'],
  ['This code is no longer active', '', '', 'Ce code n\'est plus actif', '', '', 'ይህ ኮድ ከአሁን በኋላ ንቁ አይደለም'],
  ['This code has expired', '', '', 'Ce code a expiré', '', '', 'የዚህ ኮድ ጊዜ አልፏል'],
  ['You\'ve already used this code', '', '', 'Vous avez déjà utilisé ce code', '', '', 'ይህን ኮድ አስቀድመው ተጠቅመዋል'],
  ['This code has reached its usage limit', '', '', 'Ce code a atteint sa limite d\'utilisation', '', '', 'ይህ ኮድ የአጠቃቀም ገደቡ ላይ ደርሷል'],
  ['Could not redeem this code', '', '', 'Impossible d\'utiliser ce code', '', '', 'ይህን ኮድ መጠቀም አልተቻለም'],
  ['That gift code could not be redeemed.', '', '', 'Ce code cadeau n\'a pas pu être utilisé.', '', '', 'ያ የስጦታ ኮድ ሊጠቀም አልቻለም።'],
  ['Could not load your records', '', '', 'Impossible de charger vos historiques', '', '', 'መዝገቦችዎን መጫን አልተቻለም'],
  ['Account suspended.', '', '', 'Compte suspendu.', '', '', 'መለያው ታግዷል።'],
  ['Could not generate your statement right now.', '', '', 'Impossible de générer votre relevé pour le moment.', '', '', 'አሁን መግለጫዎን ማዘጋጀት አልተቻለም።'],
  ['Could not load recharge history', '', '', 'Impossible de charger l\'historique des recharges', '', '', 'የሂሳብ መሙላት ታሪክን መጫን አልተቻለም'],
  ['Could not load withdrawal history', '', '', 'Impossible de charger l\'historique des retraits', '', '', 'የገንዘብ ማውጣት ታሪክን መጫን አልተቻለም'],
  ['Could not load your messages', '', '', 'Impossible de charger vos messages', '', '', 'መልዕክቶችዎን መጫን አልተቻለም'],
  ['Could not update this message', '', '', 'Impossible de mettre à jour ce message', '', '', 'ይህን መልዕክት ማዘመን አልተቻለም'],
  ['Session expired. Log in again.', '', '', 'Session expirée. Reconnectez-vous.', '', '', 'የክፍለ ጊዜው አብቅቷል። እንደገና ይግቡ።'],
  ['Session expired. Sign in again.', '', '', 'Session expirée. Reconnectez-vous.', '', '', 'የክፍለ ጊዜው አብቅቷል። እንደገና ይግቡ።'],
  ['Something went wrong', '', '', 'Une erreur s\'est produite', '', '', 'የሆነ ችግር ተፈጥሯል'],
  ['Request is too large', '', '', 'La requête est trop volumineuse', '', '', 'ጥያቄው በጣም ትልቅ ነው'],
  ['Your session ended. Please log in again. If this repeats, check automatic date and time on your phone.', '', '', 'Votre session a pris fin. Veuillez vous reconnecter. Si cela se répète, vérifiez la date et l\'heure automatiques de votre téléphone.', '', '', 'የክፍለ ጊዜዎ አብቅቷል። እባክዎ እንደገና ይግቡ። ይህ ከተደጋገመ በስልክዎ ላይ ራስ-ሰር ቀንና ሰዓት ያረጋግጡ።'],
  ['Could not send the code', '', '', 'Impossible d\'envoyer le code', '', '', 'ኮዱን መላክ አልተቻለም'],
  ['Please tap Send Code first.', '', '', 'Veuillez d\'abord toucher « Envoyer le code ».', '', '', 'እባክዎ መጀመሪያ «ኮድ ላክ» ን ይንኩ።'],
  ['Please confirm you are 18 or older and accept the Terms to continue.', '', '', 'Veuillez confirmer que vous avez 18 ans ou plus et accepter les conditions pour continuer.', '', '', ''],
  ['Forgot your PIN?', '', '', 'Code de retrait oublié ?', '', '', ''],
  ['Our team can reset it once they have checked it is really you. Open Help, contact customer service, and your PIN will be cleared so you can set a new one.', '', '', "Notre équipe peut le réinitialiser après avoir vérifié que c'est bien vous. Ouvrez l'aide, contactez le service client et votre code sera effacé pour que vous puissiez en créer un nouveau.", '', '', ''],
  ['Contact customer service', '', '', 'Contacter le service client', '', '', ''],
  ['Try again', '', '', 'Réessayer', '', '', ''],
  ['Could not reach the server. Check your connection and try again.', '', '', 'Impossible de joindre le serveur. Vérifiez votre connexion et réessayez.', '', '', ''],
  ['Enter the 6-digit verification code sent to your phone.', '', '', 'Saisissez le code de vérification à 6 chiffres envoyé sur votre téléphone.', '', '', 'ወደ ስልክዎ የተላከውን ባለ 6 አሃዝ የማረጋገጫ ኮድ ያስገቡ።'],
  ['The two passwords do not match.', '', '', 'Les deux mots de passe ne correspondent pas.', '', '', 'ሁለቱ የይለፍ ቃላት አይመሳሰሉም።'],
  ['Sign-up is not available right now. Check your connection and try again.', '', '', 'L\'inscription n\'est pas disponible pour le moment. Vérifiez votre connexion et réessayez.', '', '', 'ምዝገባ አሁን አይገኝም። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።'],
  ['A new code was sent. Enter the latest code.', '', '', 'Un nouveau code a été envoyé. Saisissez le dernier code.', '', '', 'አዲስ ኮድ ተልኳል። የቅርብ ጊዜውን ኮድ ያስገቡ።'],
  ['Incorrect verification code.', '', '', 'Code de vérification incorrect.', '', '', 'የተሳሳተ የማረጋገጫ ኮድ።'],
  ['Could not reset your password', '', '', 'Impossible de réinitialiser votre mot de passe', '', '', 'የይለፍ ቃልዎን ዳግም ማስጀመር አልተቻለም'],
  ['Could not claim that reward', '', '', 'Impossible de réclamer cette récompense', '', '', 'ያንን ሽልማት መጠየቅ አልተቻለም'],
  ['Reward added to your wallet', '', '', 'Récompense ajoutée à votre portefeuille', '', '', 'ሽልማቱ ቦርሳዎ ላይ ተጨምሯል'],
  ['Could not send a verification code.', '', '', 'Impossible d\'envoyer un code de vérification.', '', '', 'የማረጋገጫ ኮድ መላክ አልተቻለም።'],
  ['Could not remove the wallet.', '', '', 'Impossible de supprimer le portefeuille.', '', '', 'ቦርሳውን ማስወገድ አልተቻለም።'],
  ['Could not complete investment', '', '', 'Impossible de finaliser l\'investissement', '', '', 'ኢንቨስትመንቱን ማጠናቀቅ አልተቻለም'],
  ['Wallet balance', '', '', 'Solde du portefeuille', '', '', 'የቦርሳ ቀሪ ሂሳብ'],
  ['Airtel, or one bank', '', '', 'Airtel, ou une banque', '', '', '='],
  ['Incorrect phone number or password.', '', '', 'Numéro de téléphone ou mot de passe incorrect.', '', '', 'የተሳሳተ ስልክ ቁጥር ወይም የይለፍ ቃል።'],
  ['No account found for that number.', '', '', 'Aucun compte trouvé pour ce numéro.', '', '', 'ለዚያ ቁጥር ምንም መለያ አልተገኘም።'],
  ['An account with that number already exists.', '', '', 'Un compte avec ce numéro existe déjà.', '', '', 'በዚያ ቁጥር መለያ አስቀድሞ አለ።'],
  ['Too many attempts. Try again shortly.', '', '', 'Trop de tentatives. Réessayez sous peu.', '', '', 'ብዙ ሙከራዎች። ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Could not reach the sign-in service. Check your connection and try again.', '', '', 'Impossible de joindre le service de connexion. Vérifiez votre connexion et réessayez.', '', '', 'የመግቢያ አገልግሎቱን ማግኘት አልተቻለም። ግንኙነትዎን ያረጋግጡና እንደገና ይሞክሩ።'],
  ['This account has been disabled. Contact support.', '', '', 'Ce compte a été désactivé. Contactez l\'assistance.', '', '', 'ይህ መለያ ተሰናክሏል። ድጋፍን ያነጋግሩ።'],
  ['Enter a valid mobile number.', '', '', 'Saisissez un numéro de mobile valide.', '', '', 'ትክክለኛ የሞባይል ቁጥር ያስገቡ።'],
  ['Sign-in is temporarily unavailable. Please try again shortly.', '', '', 'La connexion est temporairement indisponible. Veuillez réessayer sous peu.', '', '', 'መግቢያ ለጊዜው አይገኝም። እባክዎ ትንሽ ቆይተው እንደገና ይሞክሩ።'],
  ['Something went wrong. Try again.', '', '', 'Une erreur s\'est produite. Réessayez.', '', '', 'የሆነ ችግር ተፈጥሯል። እንደገና ይሞክሩ።'],
  ['The payment has not been confirmed yet, and nothing is lost. If it goes through, your balance updates on its own automatically, or look under Transaction Statement later to check.', '', '', 'Le paiement n\'a pas encore été confirmé, et rien n\'est perdu. S\'il aboutit, votre solde se met à jour automatiquement, ou consultez l\'Historique du solde plus tard pour vérifier.', '', '', 'ክፍያው እስካሁን አልተረጋገጠም፣ እና ምንም አልጠፋም። ከተሳካ ቀሪ ሂሳብዎ በራሱ በራስ-ሰር ይሻሻላል፣ ወይም ለመፈተሽ ቆይተው በ«የግብይት መግለጫ» ስር ይመልከቱ።'],
  ['Bank / Wallet', '', '', 'Banque / Portefeuille', '', '', 'ባንክ / ቦርሳ'],
  ['Pay to the account shown', '', '', 'Payez sur le compte indiqué', '', '', 'ወደሚታየው መለያ ይክፈሉ'],
  ['Tap Confirm Recharge, pick a bank or wallet, copy the account and pay from your own app.', '', '', 'Touchez « Confirmer la recharge », choisissez une banque ou un portefeuille, copiez le compte et payez depuis votre propre application.', '', '', '«ሂሳብ መሙላቱን አረጋግጥ» ን ይንኩ፣ ባንክ ወይም ቦርሳ ይምረጡ፣ መለያውን ገልብጠው ከራስዎ መተግበሪያ ይክፈሉ።'],
  ['Order Amount', '', '', 'Montant de la commande', '', '', 'የትዕዛዝ መጠን'],
  ['Please choose payment', '', '', 'Veuillez choisir le paiement', '', '', 'እባክዎ የመክፈያ ዘዴ ይምረጡ'],
  ['Friendly reminder: Please use the corresponding bank to complete the transfer.', '', '', 'Rappel : veuillez utiliser la banque correspondante pour effectuer le virement.', '', '', 'ወዳጃዊ ማስታወሻ፡ ዝውውሩን ለማጠናቀቅ እባክዎ ተመሳሳይ ባንክ ይጠቀሙ።'],
  ['Please do not use interbank transfers from other banks to avoid delays and inconvenience.', '', '', 'Veuillez ne pas utiliser de virements interbancaires depuis d\'autres banques afin d\'éviter retards et désagréments.', '', '', 'መዘግየትና ችግር እንዳይፈጠር እባክዎ ከሌሎች ባንኮች የባንክ-ለባንክ ዝውውር አይጠቀሙ።'],
  ['Thank you for your understanding!', '', '', 'Merci de votre compréhension !', '', '', 'ስለተረዱን እናመሰግናለን!'],
  ['loading...', '', '', 'chargement…', '', '', 'በመጫን ላይ...'],
  ['Order Remaining', '', '', 'Temps restant', '', '', 'ቀሪ የትዕዛዝ ጊዜ'],
  ['Min', '', '', '', '', '', 'ደቂቃ'],
  ['Sec', '', '', '', '', '', 'ሰከንድ'],
  ['Step 1', '', '', 'Étape 1', '', '', 'ደረጃ 1'],
  ['Copy account for payment', '', '', 'Copier le compte pour le paiement', '', '', 'ለክፍያ መለያውን ቅዳ'],
  ['Payment Channel', '', '', 'Moyen de paiement', '', '', 'የክፍያ መንገድ'],
  ['Account Name', '', '', 'Nom du compte', '', '', 'የመለያ ስም'],
  ['Account Number', '', '', 'Numéro de compte', '', '', 'የመለያ ቁጥር'],
  ['switch', '', '', 'changer', '', '', 'ቀይር'],
  ['copy', '', '', 'copier', '', '', 'ቅዳ'],
  ['After the transfer is complete → check the SMS. The code starts with: "v2-" or "FT"', '', '', 'Une fois le virement effectué → consultez le SMS. Le code commence par : « v2- » ou « FT »', '', '', 'ዝውውሩ ከተጠናቀቀ በኋላ → ኤስኤምኤስን ይመልከቱ። ኮዱ የሚጀምረው በ "v2-" ወይም "FT" ነው'],
  ['v2-hf = enter the 23-character code', '', '', 'v2-hf = saisissez le code de 23 caractères', '', '', 'v2-hf = ባለ 23 ቁምፍ ኮዱን ያስገቡ'],
  ['FT = enter the 12-character code', '', '', 'FT = saisissez le code de 12 caractères', '', '', 'FT = ባለ 12 ቁምፍ ኮዱን ያስገቡ'],
  ['Step 2', '', '', 'Étape 2', '', '', 'ደረጃ 2'],
  ['Paste payment SMS or enter v2- or FT', '', '', 'Collez le SMS de paiement ou saisissez v2- ou FT', '', '', 'የክፍያ ኤስኤምኤስ ይለጥፉ ወይም v2- ወይም FT ያስገቡ'],
  ['Paste the confirmation message here, or enter the code (FT or v2-):', '', '', 'Collez ici le message de confirmation, ou saisissez le code (FT ou v2-) :', '', '', 'የማረጋገጫ መልዕክቱን እዚህ ይለጥፉ፣ ወይም ኮዱን ያስገቡ (FT ወይም v2-)፡'],
  ['Do not save the account number! It changes in real time. Otherwise the transfer will fail.', '', '', 'N\'enregistrez pas le numéro de compte ! Il change en temps réel. Sinon le virement échouera.', '', '', 'የመለያ ቁጥሩን አያስቀምጡ! በእውነተኛ ጊዜ ይቀየራል። ካልሆነ ዝውውሩ አይሳካም።'],
  ['Name Copied', '', '', 'Nom copié', '', '', 'ስሙ ተቀድቷል'],
  ['Copied.', '', '', 'Copié.', '', '', 'ተቀድቷል።'],
  ['please enter the correct transfer sms', '', '', 'veuillez saisir le bon SMS de virement', '', '', 'እባክዎ ትክክለኛውን የዝውውር ኤስኤምኤስ ያስገቡ'],
  ['This order has expired. Please start again.', '', '', 'Cette commande a expiré. Veuillez recommencer.', '', '', 'የዚህ ትዕዛዝ ጊዜ አብቅቷል። እባክዎ እንደገና ይጀምሩ።'],
  ['Submitted. Our team is checking your payment.', '', '', 'Envoyé. Notre équipe vérifie votre paiement.', '', '', 'ተልኳል። ቡድናችን ክፍያዎን በመፈተሽ ላይ ነው።'],
  ['This recharge is no longer open. Start a new one.', '', '', 'Cette recharge n\'est plus ouverte. Lancez-en une nouvelle.', '', '', 'ይህ ሂሳብ መሙላት ከአሁን በኋላ ክፍት አይደለም። አዲስ ይጀምሩ።'],
  ['Could not load payment options', '', '', 'Impossible de charger les options de paiement', '', '', 'የክፍያ አማራጮችን መጫን አልተቻለም'],
  ['To reset your password, please contact Support. They will set a new one for you.', '', '', 'Pour réinitialiser votre mot de passe, veuillez contacter l\'assistance. Elle en définira un nouveau pour vous.', '', '', 'የይለፍ ቃልዎን ለመቀየር እባክዎ ድጋፍን ያነጋግሩ። አዲስ ይሰጡዎታል።'],
  ['Forgot your password?', '', '', 'Mot de passe oublié ?', '', '', 'የይለፍ ቃልዎን ረሱ?'],
  ['We will help you get back in.', '', '', 'Nous vous aiderons à retrouver l\'accès.', '', '', 'ተመልሰው እንዲገቡ እንረዳዎታለን።'],
  ['Please contact Support to reset your password.', '', '', 'Veuillez contacter l\'assistance pour réinitialiser votre mot de passe.', '', '', 'የይለፍ ቃልዎን ለመቀየር እባክዎ ድጋፍን ያነጋግሩ።'],
  ['Enter a valid mobile-money phone number.', '', '', 'Saisissez un numéro Mobile Money valide.', '', '', ''],
  ['Invalid response from payment gateway', '', '', 'Réponse invalide de la passerelle de paiement', '', '', ''],
  ['No spins left. Every successful recharge gives you 1 spin.', '', '', 'Plus aucun tour. Chaque recharge réussie vous donne 1 tour.', '', '', ''],
  ['Could not load your plans', '', '', 'Impossible de charger vos plans', '', '', ''],
  ['This order is no longer open.', '', '', 'Cette commande n\'est plus ouverte.', '', '', ''],
  ['Could not send your recharge. Please try again.', '', '', 'Impossible d\'envoyer votre recharge. Veuillez réessayer.', '', '', ''],
  ['Please enter the correct transaction ID', '', '', 'Veuillez saisir le bon ID de transaction', '', '', ''],
  ['This transaction was already submitted.', '', '', 'Ce hash de transaction a déjà été envoyé.', '', '', ''],
  ['This transaction was already submitted and is being verified.', '', '', 'Cette transaction a déjà été envoyée et est en cours de vérification.', '', '', ''],
  ['A transaction was already submitted for this payment request.', '', '', 'Une transaction a déjà été envoyée pour cette demande de paiement.', '', '', ''],
  ['Every successful recharge gives you 1 spin of the wheel: try to win a reward!', '', '', 'Chaque recharge réussie vous donne 1 tour de la roue : tentez de gagner une récompense !', '', '', ''],
  ['Not confirmed on-chain yet', '', '', 'Pas encore confirmé sur la blockchain', '', '', ''],
  ['The confirmed transaction is not a matching USDT transfer to our wallet', '', '', 'La transaction confirmée n\'est pas un transfert USDT correspondant vers notre portefeuille', '', '', ''],
  ['This transfer was sent before the payment request was made, so it cannot be used for it.', '', '', 'Ce transfert a été envoyé avant la demande de paiement, il ne peut donc pas être utilisé pour elle.', '', '', ''],
  ['Invalid verification purpose', '', '', 'Objet de vérification invalide', '', '', ''],
  ['Could not parse on-chain amount', '', '', 'Impossible de lire le montant sur la blockchain', '', '', ''],
  ['No receiving wallet address configured', '', '', 'Aucune adresse de portefeuille de réception n\'est configurée', '', '', ''],
  ['Withdrawal status changed. Refresh the list.', '', '', 'Le statut du retrait a changé. Actualisez la liste.', '', '', ''],
  ['Withdraw fees are unavailable. Contact support.', '', '', 'Les frais de retrait sont indisponibles. Contactez l\'assistance.', '', '', ''],
  ['Withdraw amount is too small after fees.', '', '', 'Le montant du retrait est trop petit après frais.', '', '', ''],
  ['Finish signing up before withdrawing.', '', '', 'Terminez votre inscription avant de retirer.', '', '', ''],
  ['Purchase at least one plan before you can withdraw.', '', '', 'Achetez au moins un plan avant de pouvoir retirer.', '', '', ''],
  ['Your balance or account status changed. Please refresh and try again.', '', '', 'Votre solde ou l\'état de votre compte a changé. Actualisez et réessayez.', '', '', ''],
  ['This account is suspended. Unban it before giving an asset.', '', '', 'Ce compte est suspendu.', '', '', ''],
  ['Financial Statement', '', '', 'Relevé financier', '', '', ''],
  ['REFERENCE', '', '', 'RÉFÉRENCE', '', '', ''],
  ['DATE / TIME', '', '', 'DATE / HEURE', '', '', ''],
  ['DESCRIPTION', '', '', 'DESCRIPTION', '', '', ''],
  ['STATUS', '', '', 'STATUT', '', '', ''],
  ['AMOUNT', '', '', 'MONTANT', '', '', ''],
  ['No transactions yet.', '', '', 'Aucune transaction pour le moment.', '', '', ''],
  ['Gift Code', '', '', 'Code cadeau', '', '', ''],
  ['Check-in Reward', '', '', 'Récompense de pointage', '', '', ''],
  ['Team Reward', '', '', 'Récompense d\'équipe', '', '', ''],
  ['Mission Salary', '', '', 'Salaire de mission', '', '', ''],
  ['Mission Reward', '', '', 'Récompense de mission', '', '', ''],
  ['Reference:', '', '', 'Référence :', '', '', ''],
  ['Account holder:', '', '', 'Titulaire du compte :', '', '', ''],
  ['Wallet balance:', '', '', 'Solde du portefeuille :', '', '', ''],
  ['Total topped up:', '', '', 'Total rechargé :', '', '', ''],
  ['Total cashed out:', '', '', 'Total retiré :', '', '', ''],
  ['Generated:', '', '', 'Généré le :', '', '', ''],
  ['Total received', '', '', 'Total reçu', '', '', ''],
  ['Total paid out', '', '', 'Total payé', '', '', ''],
  ['Current wallet balance', '', '', 'Solde actuel du portefeuille', '', '', ''],
  // ---- Choco: text of the screens added added later (wheel, sign-up recovery, deposit status ...) ----
  ['Could not load the wheel', '', '', 'Impossible de charger la roue', '', '', ''],
  ['The wheel is not available right now.', '', '', 'La roue n\'est pas disponible pour le moment.', '', '', ''],
  ['Hide password', '', '', 'Masquer le mot de passe', '', '', ''],
  ['Authentication request timed out', '', '', 'La demande d\'authentification a expiré', '', '', ''],
  ['Your login session was rejected. Please log in again. If this continues, contact support.', '', '', 'Votre session de connexion a été refusée. Veuillez vous reconnecter. Si cela continue, contactez l\'assistance.', '', '', ''],
  ['Invalid response', '', '', 'Réponse invalide', '', '', ''],
  ['Request timed out. Check Transaction Statement before trying a payment again.', '', '', 'La requête a expiré. Consultez l\'Historique du solde avant de tenter un nouveau paiement.', '', '', ''],
  ['Sign-in is not available right now. Check your connection and try again.', '', '', 'La connexion n\'est pas disponible pour le moment. Vérifiez votre connexion et réessayez.', '', '', ''],
  ['Telegram Customer Service', '', '', 'Service client Telegram', '', '', ''],
  ['Your sign-up was not finished. Verify your number below to finish creating your account.', '', '', 'Votre inscription n\'est pas terminée. Vérifiez votre numéro ci-dessous pour finir de créer votre compte.', '', '', ''],
  ['Your sign-up was not finished.', '', '', 'Votre inscription n\'est pas terminée.', '', '', ''],
  ['Complete your sign-up below.', '', '', 'Terminez votre inscription ci-dessous.', '', '', ''],
  ['Opening…', '', '', 'Ouverture…', '', '', ''],
  ['Level', '', '', 'Niveau', '', '', ''],
  ['Claiming…', '', '', 'Réclamation…', '', '', ''],
  ['Saving…', '', '', 'Enregistrement…', '', '', ''],
  ['Sending code…', '', '', 'Envoi du code…', '', '', ''],
  ['Verifying…', '', '', 'Vérification…', '', '', ''],
  ['Delete wallet', '', '', 'Supprimer le portefeuille', '', '', ''],
  ['SAVING…', '', '', 'ENREGISTREMENT…', '', '', ''],
  ['REDEEMING…', '', '', 'UTILISATION…', '', '', ''],
  ['Chat with us', '', '', 'Discutez avec nous', '', '', ''],
  ['Join our group', '', '', 'Rejoignez notre groupe', '', '', ''],
  ['Chat with an agent', '', '', 'Discutez avec un conseiller', '', '', ''],
  ['No spins right now', '', '', 'Plus aucun tour pour le moment', '', '', ''],
  ['Tap SPIN to try your luck.', '', '', 'Touchez TOURNER pour tenter votre chance.', '', '', ''],
  ['Every successful recharge gives you 1 spin.', '', '', 'Chaque recharge réussie vous donne 1 tour.', '', '', ''],
  ['The wheel is turning…', '', '', 'La roue tourne…', '', '', ''],
  ['No win this time. Try your luck again!', '', '', 'Dommage, pas de gain cette fois. Retentez votre chance !', '', '', ''],
  ['Lucky Wheel', '', '', 'Roue de la chance', '', '', ''],
  ['Spin', '', '', 'Tourner', '', '', ''],
  ['You have checked in today. Your next check-in opens at midnight.', '', '', 'Vous avez déjà pointé aujourd\'hui. Le prochain pointage ouvre à minuit.', '', '', ''],
  ['Checking in…', '', '', 'Pointage en cours…', '', '', ''],
  ['Starting…', '', '', 'Démarrage…', '', '', ''],
  ['Getting your amount…', '', '', 'Obtention de votre montant…', '', '', ''],
  ['Checking payment…', '', '', 'Vérification du paiement…', '', '', ''],
  ['Checking…', '', '', 'Vérification…', '', '', ''],
  ['Congratulations! 🎉', '', '', 'Félicitations ! 🎉', '', '', ''],
  ['Back to Home', '', '', 'Retour à l\'accueil', '', '', ''],
  ['If it goes through, your balance updates on its own automatically,', '', '', 'S\'il aboutit, votre solde se met à jour automatiquement,', '', '', ''],
  ['Sending request…', '', '', 'Envoi de la demande…', '', '', ''],
  ['Withdraw can be requested at any time of day.', '', '', 'Le retrait peut être demandé à toute heure du jour.', '', '', ''],
  ['Submitting…', '', '', 'Envoi…', '', '', ''],
  ['Buying…', '', '', 'Achat en cours…', '', '', ''],
  ['Working…', '', '', 'En cours…', '', '', ''],
// ---- CHOCO ROWS BEGIN (generated by build-i18n-choco.js; French in column 4)
  ["Choco - About Choco", '', '', "Choco - À propos de Choco", '', '', ''],
  ["About Choco", '', '', "À propos de Choco", '', '', ''],
  ["Version 1.0.0 · Sweet returns, every day.", '', '', "Version 1.0.0 · Des gains aussi doux que le chocolat.", '', '', ''],
  ["Choco is a mobile money platform where members buy chocolate-themed products, earn daily profit, and grow a team for extra commission. We focus on fast mobile money payments, clear numbers and friendly support.", '', '', "Choco est une plateforme Mobile Money où les membres achètent des produits sur le thème du chocolat, gagnent chaque jour et développent une équipe pour des commissions en plus. Nous misons sur des paiements rapides, des chiffres clairs et un support attentionné.", '', '', ''],
  ["Platform rules", '', '', "Règles de la plateforme", '', '', ''],
  ["Terms of service", '', '', "Conditions d'utilisation", '', '', ''],
  ["Privacy policy", '', '', "Politique de confidentialité", '', '', ''],
  ["Choco - Announcement", '', '', "Choco - Annonce", '', '', ''],
  ["New season", '', '', "Nouvelle saison", '', '', ''],
  ["Sweet daily earnings", '', '', "Des gains doux chaque jour", '', '', ''],
  ["Pick a product and watch your balance grow.", '', '', "Choisissez un produit et regardez votre solde grandir.", '', '', ''],
  ["Shop Now", '', '', "Acheter", '', '', ''],
  ["Invite and earn", '', '', "Invitez et gagnez", '', '', ''],
  ["Earn on every friend", '', '', "Gagnez avec chaque ami", '', '', ''],
  ["Up to 20% commission on level 1.", '', '', "Jusqu'à 20 % de commission au niveau 1.", '', '', ''],
  ["Invite Friends", '', '', "Inviter des amis", '', '', ''],
  ["Daily lucky draw", '', '', "Tirage quotidien", '', '', ''],
  ["10 winners every day", '', '', "10 gagnants chaque jour", '', '', ''],
  ["Spin the wheel with a token.", '', '', "Tournez la roue avec un jeton.", '', '', ''],
  ["Spin Now", '', '', "Tourner", '', '', ''],
  ["Platform Live Since", '', '', "Plateforme en ligne depuis", '', '', ''],
  ["Hours", '', '', "Heures", '', '', ''],
  ["Seconds", '', '', "Secondes", '', '', ''],
  ["Launched On", '', '', "Lancé le", '', '', ''],
  ["Check-In", '', '', "du jour", '', '', ''],
  ["Friends", '', '', "des amis", '', '', ''],
  ["My", '', '', "Mes", '', '', ''],
  ["Help", '', '', "Centre", '', '', ''],
  ["Center", '', '', "d'aide", '', '', ''],
  ["Weekly Salary", '', '', "Salaire hebdomadaire", '', '', ''],
  ["Claim every week", '', '', "Chaque semaine", '', '', ''],
  ["Monthly Salary", '', '', "Salaire mensuel", '', '', ''],
  ["Claim every month", '', '', "Chaque mois", '', '', ''],
  ["Annual Salary", '', '', "Salaire annuel", '', '', ''],
  ["Claim every year", '', '', "Chaque année", '', '', ''],
  ["Premium collection", '', '', "Collection premium", '', '', ''],
  ["Rich cocoa. Richer returns.", '', '', "Cacao intense. Gains plus riches.", '', '', ''],
  ["Shopping", '', '', "Boutique", '', '', ''],
  ["Redeem Points", '', '', "Échanger points", '', '', ''],
  ["App Download", '', '', "Télécharger l'app", '', '', ''],
  ["Lucky Draw", '', '', "Tirage", '', '', ''],
  ["VIP Level", '', '', "Niveau VIP", '', '', ''],
  ["Gift Code", '', '', "Code cadeau", '', '', ''],
  ["Settings", '', '', "Réglages", '', '', ''],
  ["Gift code", '', '', "Code cadeau", '', '', ''],
  ["Shop", '', '', "Boutique", '', '', ''],
  ["Rewards", '', '', "Cadeaux", '', '', ''],
  ["Announcement", '', '', "Annonce", '', '', ''],
  ["Our daily lucky draw is live at 07:00 PM. Check in every day to collect tokens and win cash or points.", '', '', "Le tirage quotidien a lieu à 19 h 00. Pointez chaque jour pour gagner des jetons, puis de l'argent ou des points.", '', '', ''],
  ["Learn More", '', '', "En savoir plus", '', '', ''],
  ["Platform live since", '', '', "En ligne depuis", '', '', ''],
  ["Quick actions", '', '', "Actions rapides", '', '', ''],
  ["Quick settings", '', '', "Réglages rapides", '', '', ''],
  ["Choco - App Download", '', '', "Choco - Télécharger l'app", '', '', ''],
  ["Install Choco on your phone", '', '', "Installez Choco sur votre téléphone", '', '', ''],
  ["Faster, full screen and always one tap away.", '', '', "Plus rapide, en plein écran et toujours à portée de main.", '', '', ''],
  ["Install now", '', '', "Installer", '', '', ''],
  ["How to install", '', '', "Comment installer", '', '', ''],
  ["Open the menu", '', '', "Ouvrez le menu", '', '', ''],
  ["Tap the three dots at the top right of your browser.", '', '', "Touchez les trois points en haut à droite du navigateur.", '', '', ''],
  ["Add to Home screen", '', '', "Ajouter à l'écran d'accueil", '', '', ''],
  ["Choose Install app or Add to Home screen.", '', '', "Choisissez Installer l'application ou Ajouter à l'écran d'accueil.", '', '', ''],
  ["Open Choco", '', '', "Ouvrez Choco", '', '', ''],
  ["Find the Choco icon on your home screen.", '', '', "Trouvez l'icône Choco sur votre écran d'accueil.", '', '', ''],
  ["Tap Share", '', '', "Touchez Partager", '', '', ''],
  ["Use the share button in Safari.", '', '', "Utilisez le bouton de partage de Safari.", '', '', ''],
  ["Add to Home Screen", '', '', "Sur l'écran d'accueil", '', '', ''],
  ["Scroll down and tap Add to Home Screen.", '', '', "Faites défiler et touchez Sur l'écran d'accueil.", '', '', ''],
  ["Scan to open on another phone", '', '', "Scannez pour ouvrir sur un autre téléphone", '', '', ''],
  ["Choco - Loading", '', '', "Choco - Chargement", '', '', ''],
  ["Sweet returns, every day", '', '', "Des gains aussi doux que le chocolat", '', '', ''],
  ["Choco - Change password", '', '', "Choco - Changer le mot de passe", '', '', ''],
  ["Change password", '', '', "Changer le mot de passe", '', '', ''],
  ["Passwords do not match", '', '', "Les mots de passe ne correspondent pas", '', '', ''],
  ["Update password", '', '', "Mettre à jour", '', '', ''],
  ["At least 6 characters", '', '', "Au moins 6 caractères", '', '', ''],
  ["Choco - Daily Check-In", '', '', "Choco - Bonus du jour", '', '', ''],
  ["Daily Check-In", '', '', "Bonus du jour", '', '', ''],
  ["11 days", '', '', "11 jours", '', '', ''],
  ["3 more days for a 14-day bonus", '', '', "3 jours de plus pour le bonus de 14 jours", '', '', ''],
  ["December 2026", '', '', "Décembre 2026", '', '', ''],
  ["18 of 22 days", '', '', "18 jours sur 22", '', '', ''],
  ["M", '', '', "L", '', '', ''],
  ["T", '', '', "M", '', '', ''],
  ["W", '', '', "M", '', '', ''],
  ["F", '', '', "V", '', '', ''],
  ["S", '', '', "D", '', '', ''],
  ["Streak rewards", '', '', "Récompenses de série", '', '', ''],
  ["3-day streak", '', '', "3-jours de suite", '', '', ''],
  ["1 lucky draw token", '', '', "1 jeton de tirage", '', '', ''],
  ["7-day streak", '', '', "7-jours de suite", '', '', ''],
  ["14-day streak", '', '', "14-jours de suite", '', '', ''],
  ["30-day streak", '', '', "30-jours de suite", '', '', ''],
  ["Choco - Settings", '', '', "Choco - Réglages", '', '', ''],
  ["Amina Nakato", '', '', "Kouassi Adjoua", '', '', ''],
  ["Account & security", '', '', "Compte et sécurité", '', '', ''],
  ["Withdrawal PIN", '', '', "Code de retrait", '', '', ''],
  ["Protects your withdrawals", '', '', "Protège vos retraits", '', '', ''],
  ["Payout account", '', '', "Compte de retrait", '', '', ''],
  ["Preferences", '', '', "Préférences", '', '', ''],
  ["Push notifications", '', '', "Notifications push", '', '', ''],
  ["Draw reminder at 07:00 PM", '', '', "Rappel du tirage à 19 h 00", '', '', ''],
  ["App download", '', '', "Télécharger l'app", '', '', ''],
  ["Log out", '', '', "Se déconnecter", '', '', ''],
  ["Log out?", '', '', "Se déconnecter ?", '', '', ''],
  ["You will need your phone number and password to log in again.", '', '', "Vous aurez besoin de votre numéro et de votre mot de passe pour vous reconnecter.", '', '', ''],
  ["Choco - Confirm payment", '', '', "Choco - Confirmer le paiement", '', '', ''],
  ["Confirm payment", '', '', "Confirmer le paiement", '', '', ''],
  ["We sent a payment request to", '', '', "Nous avons envoyé une demande de paiement au", '', '', ''],
  ["Enter your PIN to complete the deposit.", '', '', "Saisissez votre code pour terminer le dépôt.", '', '', ''],
  ["Expires in", '', '', "Expire dans", '', '', ''],
  ["Check your phone", '', '', "Regardez votre téléphone", '', '', ''],
  ["A mobile money prompt should appear in a few seconds.", '', '', "Une demande Mobile Money doit apparaître dans quelques secondes.", '', '', ''],
  ["Enter your PIN", '', '', "Saisissez votre code", '', '', ''],
  ["Only enter it on the official prompt.", '', '', "Saisissez-le uniquement sur la demande officielle.", '', '', ''],
  ["Wait for confirmation", '', '', "Attendez la confirmation", '', '', ''],
  ["Your balance updates automatically.", '', '', "Votre solde est mis à jour automatiquement.", '', '', ''],
  ["MTN Mobile Money", '', '', "Orange Money", '', '', ''],
  ["Reference", '', '', "Référence", '', '', ''],
  ["Status", '', '', "Statut", '', '', ''],
  ["Waiting for approval", '', '', "En attente d'approbation", '', '', ''],
  ["Checking payment status...", '', '', "Vérification du paiement...", '', '', ''],
  ["I have paid", '', '', "J'ai payé", '', '', ''],
  ["Choco - Empty states", '', '', "Choco - États vides", '', '', ''],
  ["Empty states", '', '', "États vides", '', '', ''],
  ["No orders yet", '', '', "Aucune commande", '', '', ''],
  ["Buy your first product and start earning every day.", '', '', "Achetez votre premier produit et gagnez chaque jour.", '', '', ''],
  ["Go shopping", '', '', "Aller à la boutique", '', '', ''],
  ["No notifications", '', '', "Aucune notification", '', '', ''],
  ["You are all caught up. New messages will show here.", '', '', "Vous êtes à jour. Les nouveaux messages apparaîtront ici.", '', '', ''],
  ["No transactions", '', '', "Aucune transaction", '', '', ''],
  ["Your deposits, withdrawals and earnings will be listed here.", '', '', "Vos dépôts, retraits et gains seront listés ici.", '', '', ''],
  ["Make a deposit", '', '', "Faire un dépôt", '', '', ''],
  ["No team members yet", '', '', "Pas encore de membres", '', '', ''],
  ["Share your invite link and earn commission on every purchase.", '', '', "Partagez votre lien d'invitation et gagnez une commission sur chaque achat.", '', '', ''],
  ["Invite friends", '', '', "Inviter des amis", '', '', ''],
  ["No tokens today", '', '', "Aucun jeton aujourd'hui", '', '', ''],
  ["Check in daily or redeem points to get a lucky draw token.", '', '', "Pointez chaque jour ou échangez des points pour obtenir un jeton.", '', '', ''],
  ["Daily check-in", '', '', "Bonus du jour", '', '', ''],
  ["Connection problem", '', '', "Problème de connexion", '', '', ''],
  ["We could not load this page. Check your internet and try again.", '', '', "Impossible de charger cette page. Vérifiez votre connexion et réessayez.", '', '', ''],
  ["Try again", '', '', "Réessayer", '', '', ''],
  ["Choco - Enter code", '', '', "Choco - Saisir le code", '', '', ''],
  ["Enter the code", '', '', "Saisissez le code", '', '', ''],
  ["Resend code in", '', '', "Renvoyer le code dans", '', '', ''],
  ["Reset password", '', '', "Réinitialiser", '', '', ''],
  ["Choco - Forgot password", '', '', "Choco - Mot de passe oublié", '', '', ''],
  ["We will text you a 6-digit code", '', '', "Nous vous enverrons un code à 6 chiffres par SMS", '', '', ''],
  ["Use the phone number you registered with. The code is valid for 10 minutes.", '', '', "Utilisez le numéro avec lequel vous vous êtes inscrit. Le code est valable 10 minutes.", '', '', ''],
  ["Send code", '', '', "Envoyer le code", '', '', ''],
  ["Back to log in", '', '', "Retour à la connexion", '', '', ''],
  ["Select country", '', '', "Choisir le pays", '', '', ''],
  ["Ivory Coast", '', '', "Côte d'Ivoire", '', '', ''],
  ["Country", '', '', "Pays", '', '', ''],
  ["Search country or code", '', '', "Rechercher un pays ou un indicatif", '', '', ''],
  ["Choco - Gift Code", '', '', "Choco - Code cadeau", '', '', ''],
  ["Redeem a gift code", '', '', "Utiliser un code cadeau", '', '', ''],
  ["Enter the 4-character code from our channel to get a surprise bonus.", '', '', "Saisissez le code à 4 caractères de notre chaîne pour recevoir un bonus surprise.", '', '', ''],
  ["Redeem", '', '', "Utiliser", '', '', ''],
  ["Recent codes", '', '', "Codes récents", '', '', ''],
  ["Each code can be used once per member and may expire. Follow our WhatsApp channel for new codes.", '', '', "Chaque code est utilisable une fois par membre et peut expirer. Suivez notre chaîne WhatsApp pour les nouveaux codes.", '', '', ''],
  ["Code redeemed!", '', '', "Code utilisé !", '', '', ''],
  ["Great", '', '', "Super", '', '', ''],
  ["Choco - Help Center", '', '', "Choco - Centre d'aide", '', '', ''],
  ["Help Center", '', '', "Centre d'aide", '', '', ''],
  ["How can we help?", '', '', "Comment pouvons-nous aider ?", '', '', ''],
  ["Our team replies every day from 8:00 AM to 8:00 PM.", '', '', "Notre équipe répond tous les jours de 8 h à 20 h.", '', '', ''],
  ["News and gift codes", '', '', "Actus et codes cadeaux", '', '', ''],
  ["Working hours", '', '', "Horaires", '', '', ''],
  ["8:00 AM - 8:00 PM", '', '', "8 h - 20 h", '', '', ''],
  ["Frequently asked questions", '', '', "Questions fréquentes", '', '', ''],
  ["How do daily earnings work?", '', '', "Comment fonctionnent les gains quotidiens ?", '', '', ''],
  ["Each active product pays its daily profit automatically at 06:00. Your principal returns at the end of the cycle.", '', '', "Chaque produit actif verse son gain quotidien automatiquement à 06:00. Votre capital revient à la fin du cycle.", '', '', ''],
  ["How long do withdrawals take?", '', '', "Combien de temps dure un retrait ?", '', '', ''],
  ["Most withdrawals are processed within minutes between 9:00 AM and 6:00 PM, Monday to Saturday.", '', '', "La plupart des retraits sont traités en quelques minutes, de 9 h à 18 h, du lundi au samedi.", '', '', ''],
  ["How do I get lucky draw tokens?", '', '', "Comment obtenir des jetons de tirage ?", '', '', ''],
  ["Check in daily, redeem points, or enter a token posted in our channel.", '', '', "Pointez chaque jour, échangez des points ou saisissez un jeton publié sur notre chaîne.", '', '', ''],
  ["I forgot my password", '', '', "J'ai oublié mon mot de passe", '', '', ''],
  ["Use \"Forgot password\" on the login page. We will text you a 6-digit code.", '', '', "Utilisez « Mot de passe oublié » sur la page de connexion. Nous vous enverrons un code à 6 chiffres.", '', '', ''],
  ["Is my money safe?", '', '', "Mon argent est-il en sécurité ?", '', '', ''],
  ["Payments are processed by licensed mobile money providers and protected by your PIN.", '', '', "Les paiements sont traités par des opérateurs Mobile Money agréés et protégés par votre code.", '', '', ''],
  ["Choco - Home", '', '', "Choco - Accueil", '', '', ''],
  ["Choco - Log in", '', '', "Choco - Connexion", '', '', ''],
  ["Log in to keep earning", '', '', "Connectez-vous pour continuer à gagner", '', '', ''],
  ["Password", '', '', "Mot de passe", '', '', ''],
  ["Forgot password?", '', '', "Mot de passe oublié ?", '', '', ''],
  ["Log in", '', '', "Se connecter", '', '', ''],
  ["New to Choco?", '', '', "Nouveau sur Choco ?", '', '', ''],
  ["Create account", '', '', "Créer un compte", '', '', ''],
  ["By continuing you accept our", '', '', "En continuant, vous acceptez nos", '', '', ''],
  ["Terms", '', '', "Conditions", '', '', ''],
  ["and", '', '', "et notre", '', '', ''],
  ["Privacy Policy", '', '', "Politique de confidentialité", '', '', ''],
  ["Daily draw at 07:00 PM", '', '', "Tirage à 19 h 00", '', '', ''],
  ["Hello Amina,", '', '', "Bonjour Kouassi,", '', '', ''],
  ["Our daily lucky draw starts every day at 07:00 PM. Ten members win cash or points, and rewards are credited instantly.", '', '', "Notre tirage quotidien a lieu chaque jour à 19 h 00. Dix membres gagnent de l'argent ou des points, crédités instantanément.", '', '', ''],
  ["Check in daily to collect tokens. Each token is valid for one draw only.", '', '', "Pointez chaque jour pour recevoir des jetons. Chaque jeton est valable pour un seul tirage.", '', '', ''],
  ["Go to Lucky Draw", '', '', "Aller au tirage", '', '', ''],
  ["Delete", '', '', "Supprimer", '', '', ''],
  ["System", '', '', "Système", '', '', ''],
  ["Collect your tokens and spin the wheel today for a chance to win cash.", '', '', "Récupérez vos jetons et tournez la roue aujourd'hui pour gagner de l'argent.", '', '', ''],
  ["2h", '', '', "2 h", '', '', ''],
  ["Deposit successful", '', '', "Dépôt réussi", '', '', ''],
  ["5h", '', '', "5 h", '', '', ''],
  ["Daily earnings credited", '', '', "Gains du jour crédités", '', '', ''],
  ["8h", '', '', "8 h", '', '', ''],
  ["New team member", '', '', "Nouveau membre d'équipe", '', '', ''],
  ["Sarah M. joined with your invite code.", '', '', "Sarah M. s'est inscrite avec votre code.", '', '', ''],
  ["1d", '', '', "1 j", '', '', ''],
  ["Withdrawal processing", '', '', "Retrait en cours", '', '', ''],
  ["Your withdrawal request is being processed.", '', '', "Votre demande de retrait est en cours de traitement.", '', '', ''],
  ["New gift code", '', '', "Nouveau code cadeau", '', '', ''],
  ["A new gift code was posted in our WhatsApp channel.", '', '', "Un nouveau code cadeau a été publié sur notre chaîne WhatsApp.", '', '', ''],
  ["2d", '', '', "2 j", '', '', ''],
  ["Mark all read", '', '', "Tout marquer comme lu", '', '', ''],
  ["Choco - Order details", '', '', "Choco - Détails de la commande", '', '', ''],
  ["Order details", '', '', "Détails de la commande", '', '', ''],
  ["Milk Bar", '', '', "Tablette au lait", '', '', ''],
  ["Running", '', '', "En cours", '', '', ''],
  ["#CH20261174 · 45 days", '', '', "#CH20261174 · 45 jours", '', '', ''],
  ["Day 12/45", '', '', "Jour 12/45", '', '', ''],
  ["Earned so far", '', '', "Déjà gagné", '', '', ''],
  ["Total return", '', '', "Retour total", '', '', ''],
  ["Order information", '', '', "Informations sur la commande", '', '', ''],
  ["Order number", '', '', "Numéro de commande", '', '', ''],
  ["Purchased on", '', '', "Acheté le", '', '', ''],
  ["Daily Profit", '', '', "Gain par jour", '', '', ''],
  ["Cashback received", '', '', "Cashback reçu", '', '', ''],
  ["Ends on", '', '', "Fin le", '', '', ''],
  ["Payout history", '', '', "Historique des gains", '', '', ''],
  ["Today, 06:00", '', '', "Aujourd'hui, 06:00", '', '', ''],
  ["Yesterday, 06:00", '', '', "Hier, 06:00", '', '', ''],
  ["Day 13", '', '', "Jour 13", '', '', ''],
  ["Tomorrow, 06:00", '', '', "Demain, 06:00", '', '', ''],
  ["Invite friends and earn", '', '', "Invitez des amis et gagnez", '', '', ''],
  ["Choco - My Orders", '', '', "Choco - Mes commandes", '', '', ''],
  ["My Orders", '', '', "Mes commandes", '', '', ''],
  ["Total invested", '', '', "Total investi", '', '', ''],
  ["Active (3)", '', '', "En cours (3)", '', '', ''],
  ["Finished (2)", '', '', "Terminés (2)", '', '', ''],
  ["Cocoa Pod", '', '', "Cabosse dorée", '', '', ''],
  ["Order #CH20261137", '', '', "Commande #CH20261137", '', '', ''],
  ["Day 12/30", '', '', "Jour 12/30", '', '', ''],
  ["Order #CH20261174", '', '', "Commande #CH20261174", '', '', ''],
  ["Praline Box", '', '', "Coffret pralinés", '', '', ''],
  ["Order #CH20261211", '', '', "Commande #CH20261211", '', '', ''],
  ["Day 27/55", '', '', "Jour 27/55", '', '', ''],
  ["Day 30/30", '', '', "Jour 30/30", '', '', ''],
  ["Ended on", '', '', "Terminé le", '', '', ''],
  ["Truffle Tin", '', '', "Boîte de truffes", '', '', ''],
  ["Order #CH20261248", '', '', "Commande #CH20261248", '', '', ''],
  ["Day 60/60", '', '', "Jour 60/60", '', '', ''],
  ["Choco - Exchange Points", '', '', "Choco - Échanger des points", '', '', ''],
  ["Exchange Points", '', '', "Échanger des points", '', '', ''],
  ["Total Points", '', '', "Total des points", '', '', ''],
  ["Rate", '', '', "Taux", '', '', ''],
  ["Points to exchange", '', '', "Points à échanger", '', '', ''],
  ["All · 340 P", '', '', "Tout · 340 P", '', '', ''],
  ["You exchange", '', '', "Vous échangez", '', '', ''],
  ["You receive", '', '', "Vous recevez", '', '', ''],
  ["Credited to", '', '', "Crédité sur", '', '', ''],
  ["History", '', '', "Historique", '', '', ''],
  ["Exchange", '', '', "Échange", '', '', ''],
  ["Check-in bonus", '', '', "Bonus du jour", '', '', ''],
  ["Lucky draw", '', '', "Tirage", '', '', ''],
  ["Exchange now", '', '', "Échanger maintenant", '', '', ''],
  ["Choco - Privacy policy", '', '', "Choco - Politique de confidentialité", '', '', ''],
  ["Your privacy matters. This page explains what we do with your information.", '', '', "Votre vie privée compte. Cette page explique ce que nous faisons de vos informations.", '', '', ''],
  ["1. What we collect", '', '', "1. Ce que nous collectons", '', '', ''],
  ["Phone number, name, transaction history and device information needed to run the service.", '', '', "Numéro de téléphone, nom, historique des transactions et informations sur l'appareil nécessaires au service.", '', '', ''],
  ["2. How we use it", '', '', "2. Comment nous l'utilisons", '', '', ''],
  ["To process payments, protect your account, send notifications and improve Choco.", '', '', "Pour traiter les paiements, protéger votre compte, envoyer des notifications et améliorer Choco.", '', '', ''],
  ["3. Sharing", '', '', "3. Partage", '', '', ''],
  ["We share data only with payment providers and when required by law. We never sell your data.", '', '', "Nous partageons les données uniquement avec les prestataires de paiement et si la loi l'exige. Nous ne vendons jamais vos données.", '', '', ''],
  ["4. Your choices", '', '', "4. Vos choix", '', '', ''],
  ["You can change your password, PIN and notification settings at any time, or ask us to delete your account.", '', '', "Vous pouvez modifier votre mot de passe, votre code et vos notifications à tout moment, ou demander la suppression de votre compte.", '', '', ''],
  ["Last updated: 1 December 2026", '', '', "Dernière mise à jour : 1er décembre 2026", '', '', ''],
  ["Choco - Product details", '', '', "Choco - Détails du produit", '', '', ''],
  ["Product details", '', '', "Détails du produit", '', '', ''],
  ["30 Days", '', '', "30 Jours", '', '', ''],
  ["Invite Bonus", '', '', "Bonus parrainage", '', '', ''],
  ["Cashback", '', '', "Remise", '', '', ''],
  ["Details", '', '', "Détails", '', '', ''],
  ["Cycle", '', '', "Durée", '', '', ''],
  ["30 days", '', '', "30 jours", '', '', ''],
  ["Daily profit paid", '', '', "Gain quotidien versé", '', '', ''],
  ["Every day at 06:00", '', '', "Chaque jour à 06:00", '', '', ''],
  ["Principal returned", '', '', "Capital restitué", '', '', ''],
  ["At the end of the cycle", '', '', "À la fin du cycle", '', '', ''],
  ["Purchase limit", '', '', "Limite d'achat", '', '', ''],
  ["1 per member", '', '', "1 par membre", '', '', ''],
  ["Buy the product", '', '', "Achetez le produit", '', '', ''],
  ["Paid from your wallet balance.", '', '', "Payé avec le solde de votre portefeuille.", '', '', ''],
  ["Earn every day", '', '', "Gagnez chaque jour", '', '', ''],
  ["Daily profit is credited automatically.", '', '', "Le gain quotidien est crédité automatiquement.", '', '', ''],
  ["Cycle completes", '', '', "Fin du cycle", '', '', ''],
  ["Your principal comes back to your wallet.", '', '', "Votre capital revient dans votre portefeuille.", '', '', ''],
  ["Confirm purchase", '', '', "Confirmer l'achat", '', '', ''],
  ["Cashback you get", '', '', "Remise reçue", '', '', ''],
  ["Not enough balance. Deposit at least", '', '', "Solde insuffisant. Déposez au moins", '', '', ''],
  ["to continue.", '', '', "pour continuer.", '', '', ''],
  ["Share", '', '', "Partager", '', '', ''],
  ["Balance after purchase", '', '', "Solde après l'achat", '', '', ''],
  ["I have read the", '', '', "J'ai lu les", '', '', ''],
  ["product rules", '', '', "règles du produit", '', '', ''],
  ["Choco - Profile", '', '', "Choco - Profil", '', '', ''],
  ["Invite Code: CHOC4K9", '', '', "Code d'invitation: CHOC4K9", '', '', ''],
  ["My Wallet", '', '', "Mon portefeuille", '', '', ''],
  ["View All", '', '', "Tout voir", '', '', ''],
  ["Total Earnings", '', '', "Gains totaux", '', '', ''],
  ["Total Deposit", '', '', "Total des dépôts", '', '', ''],
  ["Total Withdrawal", '', '', "Total des retraits", '', '', ''],
  ["12 Members", '', '', "12 Membres", '', '', ''],
  ["Quick Access", '', '', "Accès rapide", '', '', ''],
  ["My Team", '', '', "Mon équipe", '', '', ''],
  ["Choco rewards", '', '', "Récompenses Choco", '', '', ''],
  ["Unwrap daily surprises", '', '', "Des surprises chaque jour", '', '', ''],
  ["Explore Now", '', '', "Découvrir", '', '', ''],
  ["Change photo", '', '', "Changer la photo", '', '', ''],
  ["Show or hide balance", '', '', "Afficher ou masquer le solde", '', '', ''],
  ["Choco - Redeem Points", '', '', "Choco - Échanger les points", '', '', ''],
  ["Tokens", '', '', "Jetons", '', '', ''],
  ["Cash", '', '', "Argent", '', '', ''],
  ["Perks", '', '', "Avantages", '', '', ''],
  ["Lucky draw token", '', '', "Jeton de tirage", '', '', ''],
  ["Need more points", '', '', "Points insuffisants", '', '', ''],
  ["3-spin pack", '', '', "Pack de 3 tours", '', '', ''],
  ["Free Cocoa Pod trial", '', '', "Essai gratuit Cabosse", '', '', ''],
  ["VIP booster 7 days", '', '', "Booster VIP 7 jours", '', '', ''],
  ["Mystery chocolate", '', '', "Chocolat mystère", '', '', ''],
  ["Choco - Rewards", '', '', "Choco - Cadeaux", '', '', ''],
  ["Use token, spin the wheel and win amazing rewards!", '', '', "Utilisez un jeton, tournez la roue et gagnez de superbes récompenses !", '', '', ''],
  ["Your Tokens", '', '', "Vos jetons", '', '', ''],
  ["Draw Time", '', '', "Heure du tirage", '', '', ''],
  ["07:00 PM", '', '', "19:00", '', '', ''],
  ["Enter token to activate wheel", '', '', "Saisir un jeton pour activer la roue", '', '', ''],
  ["Activate", '', '', "Activer", '', '', ''],
  ["Note: Each token can only be used once. Token will be valid for today's draw only.", '', '', "Remarque : chaque jeton ne sert qu'une fois et n'est valable que pour le tirage du jour.", '', '', ''],
  ["1 Token", '', '', "1 Jeton", '', '', ''],
  ["10 lucky users will win daily!", '', '', "10 gagnants chanceux chaque jour !", '', '', ''],
  ["Rewards will be credited instantly to your account.", '', '', "Les gains sont crédités instantanément sur votre compte.", '', '', ''],
  ["Prize Guide", '', '', "Guide des gains", '', '', ''],
  ["Winners", '', '', "Gagnants", '', '', ''],
  ["1 winner", '', '', "1 gagnant", '', '', ''],
  ["2 winners", '', '', "2 gagnants", '', '', ''],
  ["3 winners", '', '', "3 gagnants", '', '', ''],
  ["Today, 07:00 PM", '', '', "Aujourd'hui, 19:00", '', '', ''],
  ["Yesterday", '', '', "Hier", '', '', ''],
  ["Enter your token number", '', '', "Entrez le numéro du jeton", '', '', ''],
  ["Token number", '', '', "Numéro du jeton", '', '', ''],
  ["Lucky wheel", '', '', "Roue de la chance", '', '', ''],
  ["Spin the wheel", '', '', "Tourner la roue", '', '', ''],
  ["Choco - Platform rules", '', '', "Choco - Règles de la plateforme", '', '', ''],
  ["Please read these rules carefully. They keep Choco fair for every member.", '', '', "Lisez attentivement ces règles. Elles garantissent l'équité pour tous les membres.", '', '', ''],
  ["1. Deposits", '', '', "1. Dépôts", '', '', ''],
  ["2. Withdrawals", '', '', "2. Retraits", '', '', ''],
  ["3. Products", '', '', "3. Produits", '', '', ''],
  ["Daily profit is paid automatically. The principal is returned at the end of each cycle.", '', '', "Le gain quotidien est versé automatiquement. Le capital est restitué à la fin de chaque cycle.", '', '', ''],
  ["4. Lucky draw", '', '', "4. Tirage", '', '', ''],
  ["Each token is valid for one draw on the day it is activated. Ten members win every day.", '', '', "Chaque jeton est valable pour un tirage le jour de son activation. Dix membres gagnent chaque jour.", '', '', ''],
  ["5. Fair use", '', '', "5. Usage équitable", '', '', ''],
  ["One account per person. Multiple accounts or abuse can lead to suspension.", '', '', "Un compte par personne. Les comptes multiples ou les abus peuvent entraîner une suspension.", '', '', ''],
  ["Choco - Annual Salary", '', '', "Choco - Salaire annuel", '', '', ''],
  ["Requirements", '', '', "Conditions", '', '', ''],
  ["Active product", '', '', "Produit actif", '', '', ''],
  ["Done", '', '', "Rempli", '', '', ''],
  ["100 team members", '', '', "100 membres d'équipe", '', '', ''],
  ["Not yet", '', '', "Pas encore", '', '', ''],
  ["Next claim", '', '', "Prochaine demande", '', '', ''],
  ["Time left", '', '', "Temps restant", '', '', ''],
  ["Last claimed", '', '', "Dernière demande", '', '', ''],
  ["Claim history", '', '', "Historique", '', '', ''],
  ["No claims yet. Meet the requirements to claim your first salary.", '', '', "Aucune demande pour le moment. Remplissez les conditions pour réclamer votre premier salaire.", '', '', ''],
  ["Requirements not met", '', '', "Conditions non remplies", '', '', ''],
  ["Choco - Monthly Salary", '', '', "Choco - Salaire mensuel", '', '', ''],
  ["20 team members", '', '', "20 membres d'équipe", '', '', ''],
  ["VIP 3 or higher", '', '', "VIP 3 ou plus", '', '', ''],
  ["Choco - Weekly Salary", '', '', "Choco - Salaire hebdomadaire", '', '', ''],
  ["5 team members", '', '', "5 membres d'équipe", '', '', ''],
  ["VIP 2 or higher", '', '', "VIP 2 ou plus", '', '', ''],
  ["Choco - Shop", '', '', "Choco - Boutique", '', '', ''],
  ["Choose a product and start earning", '', '', "Choisissez un produit et commencez à gagner", '', '', ''],
  ["View your orders", '', '', "Voir vos commandes", '', '', ''],
  ["All Products", '', '', "Tous les produits", '', '', ''],
  ["Featured", '', '', "Vedettes", '', '', ''],
  ["Total Return", '', '', "Retour total", '', '', ''],
  ["Earn daily profit and get attractive bonuses.", '', '', "Gagnez chaque jour et profitez de bonus attractifs.", '', '', ''],
  ["100% Secure", '', '', "100 % sécurisé", '', '', ''],
  ["45 Days", '', '', "45 Jours", '', '', ''],
  ["55 Days", '', '', "55 Jours", '', '', ''],
  ["60 Days", '', '', "60 Jours", '', '', ''],
  ["Hazelnut Crunch", '', '', "Croquant noisette", '', '', ''],
  ["75 Days", '', '', "75 Jours", '', '', ''],
  ["Sold out", '', '', "Épuisé", '', '', ''],
  ["Royal Reserve", '', '', "Réserve royale", '', '', ''],
  ["90 Days", '', '', "90 Jours", '', '', ''],
  ["Coming soon", '', '', "Bientôt", '', '', ''],
  ["No products here yet", '', '', "Aucun produit pour le moment", '', '', ''],
  ["New chocolate collections are coming soon. Check back later or browse all products.", '', '', "De nouvelles collections arrivent bientôt. Revenez plus tard ou parcourez tous les produits.", '', '', ''],
  ["Choco - Sign up", '', '', "Choco - Inscription", '', '', ''],
  ["Create your account", '', '', "Créez votre compte", '', '', ''],
  ["Join Choco and get a welcome bonus", '', '', "Rejoignez Choco et recevez un bonus de bienvenue", '', '', ''],
  ["Confirm password", '', '', "Confirmer le mot de passe", '', '', ''],
  ["Invite code", '', '', "Code d'invitation", '', '', ''],
  ["(optional)", '', '', "(facultatif)", '', '', ''],
  ["Security code", '', '', "Code de sécurité", '', '', ''],
  ["Tap the code to get a new one.", '', '', "Touchez le code pour en obtenir un nouveau.", '', '', ''],
  ["I am 18 or older and I agree to the", '', '', "J'ai 18 ans ou plus et j'accepte les", '', '', ''],
  ["Enter invite code", '', '', "Saisir le code d'invitation", '', '', ''],
  ["Type the code", '', '', "Saisir le code", '', '', ''],
  ["Refresh code", '', '', "Actualiser le code", '', '', ''],
  ["Choco - Loading states", '', '', "Choco - États de chargement", '', '', ''],
  ["Loading states", '', '', "États de chargement", '', '', ''],
  ["Page navigation", '', '', "Navigation entre pages", '', '', ''],
  ["Every page change shows a thin progress bar and a loader, then the skeleton of the next page for about 0.65 s. Tap any link in the prototype to see it. Add ?skel=1 to any page URL to freeze the skeleton.", '', '', "Chaque changement de page affiche une fine barre de progression et un loader, puis le squelette de la page suivante pendant environ 0,65 s. Touchez un lien du prototype pour le voir. Ajoutez ?skel=1 à l'URL d'une page pour figer le squelette.", '', '', ''],
  ["Skeletons by page", '', '', "Squelettes par page", '', '', ''],
  ["Choco - My Team", '', '', "Choco - Mon équipe", '', '', ''],
  ["Total commission", '', '', "Commission totale", '', '', ''],
  ["Members", '', '', "Membres", '', '', ''],
  ["Scan to sign up with your invite code", '', '', "Scannez pour s'inscrire avec votre code", '', '', ''],
  ["Link", '', '', "Lien", '', '', ''],
  ["Share link", '', '', "Partager le lien", '', '', ''],
  ["Save QR", '', '', "Enregistrer le QR", '', '', ''],
  ["Team members", '', '', "Membres de l'équipe", '', '', ''],
  ["Commission summary", '', '', "Résumé des commissions", '', '', ''],
  ["Level 1 · 20%", '', '', "Niveau 1 · 20 %", '', '', ''],
  ["Level 2 · 5%", '', '', "Niveau 2 · 5 %", '', '', ''],
  ["Level 3 · 1%", '', '', "Niveau 3 · 1 %", '', '', ''],
  ["Choco - Terms of service", '', '', "Choco - Conditions d'utilisation", '', '', ''],
  ["Welcome to Choco. These terms explain how the service works.", '', '', "Bienvenue sur Choco. Ces conditions expliquent le fonctionnement du service.", '', '', ''],
  ["1. Acceptance", '', '', "1. Acceptation", '', '', ''],
  ["By creating an account you agree to these terms and to our privacy policy.", '', '', "En créant un compte, vous acceptez ces conditions et notre politique de confidentialité.", '', '', ''],
  ["2. Eligibility", '', '', "2. Éligibilité", '', '', ''],
  ["You must be 18 or older and provide accurate information.", '', '', "Vous devez avoir 18 ans ou plus et fournir des informations exactes.", '', '', ''],
  ["3. Your account", '', '', "3. Votre compte", '', '', ''],
  ["Keep your password and withdrawal PIN secret. You are responsible for activity on your account.", '', '', "Gardez votre mot de passe et votre code de retrait secrets. Vous êtes responsable de l'activité de votre compte.", '', '', ''],
  ["4. Payments", '', '', "4. Paiements", '', '', ''],
  ["Payments are handled by licensed mobile money providers. Fees and limits are shown before you confirm.", '', '', "Les paiements sont traités par des opérateurs Mobile Money agréés. Les frais et limites sont affichés avant confirmation.", '', '', ''],
  ["5. Prize draw", '', '', "5. Tirage au sort", '', '', ''],
  ["Draw results are final. Prizes are credited instantly to your wallet.", '', '', "Les résultats du tirage sont définitifs. Les gains sont crédités instantanément sur votre portefeuille.", '', '', ''],
  ["6. Changes", '', '', "6. Modifications", '', '', ''],
  ["We may update these terms and will notify you in the app.", '', '', "Nous pouvons modifier ces conditions et vous en informerons dans l'application.", '', '', ''],
  ["Choco - Toasts", '', '', "Choco - Messages brefs", '', '', ''],
  ["Toasts", '', '', "Messages brefs", '', '', ''],
  ["Short messages appear at the top for 2.6 seconds.", '', '', "Les messages brefs apparaissent en haut pendant 2,6 secondes.", '', '', ''],
  ["Wrong password. Try again.", '', '', "Mot de passe incorrect. Réessayez.", '', '', ''],
  ["Copied to clipboard", '', '', "Copié dans le presse-papiers", '', '', ''],
  ["The mobile-money service is busy. Please try again.", '', '', "Le service Mobile Money est occupé. Réessayez.", '', '', ''],
  ["Success", '', '', "Succès", '', '', ''],
  ["Error", '', '', "Erreur", '', '', ''],
  ["Choco - Transaction details", '', '', "Choco - Détails de la transaction", '', '', ''],
  ["Transaction details", '', '', "Détails de la transaction", '', '', ''],
  ["Wallet recharge", '', '', "Recharge du portefeuille", '', '', ''],
  ["Successful", '', '', "Réussi", '', '', ''],
  ["Phone", '', '', "Téléphone", '', '', ''],
  ["Fee", '', '', "Frais", '', '', ''],
  ["Balance after", '', '', "Solde après", '', '', ''],
  ["Request sent", '', '', "Demande envoyée", '', '', ''],
  ["Approved on phone", '', '', "Validé sur le téléphone", '', '', ''],
  ["Wallet credited", '', '', "Portefeuille crédité", '', '', ''],
  ["Need help with this transaction?", '', '', "Besoin d'aide pour cette transaction ?", '', '', ''],
  ["Copy reference", '', '', "Copier la référence", '', '', ''],
  ["Deposits", '', '', "Dépôts", '', '', ''],
  ["Today", '', '', "Aujourd'hui", '', '', ''],
  ["Today, 14:32", '', '', "Aujourd'hui, 14:32", '', '', ''],
  ["Purchase · Cocoa Pod", '', '', "Achat · Cabosse dorée", '', '', ''],
  ["Today, 14:35", '', '', "Aujourd'hui, 14:35", '', '', ''],
  ["Daily earnings · Milk Bar", '', '', "Gains du jour · Tablette au lait", '', '', ''],
  ["Withdrawal", '', '', "Retrait", '', '', ''],
  ["Yesterday, 17:10", '', '', "Hier, 17:10", '', '', ''],
  ["Level 1 reward · Brian K.", '', '', "Prime niveau 1 · Brian K.", '', '', ''],
  ["Yesterday, 11:02", '', '', "Hier, 11:02", '', '', ''],
  ["Earlier", '', '', "Plus tôt", '', '', ''],
  ["Lucky draw prize", '', '', "Gain du tirage", '', '', ''],
  ["Withdrawal · refunded", '', '', "Retrait · remboursé", '', '', ''],
  ["You have reached the end", '', '', "Vous êtes arrivé à la fin", '', '', ''],
  ["Filter", '', '', "Filtrer", '', '', ''],
  ["Choco - VIP Level", '', '', "Choco - Niveau VIP", '', '', ''],
  ["Current level", '', '', "Niveau actuel", '', '', ''],
  ["VIP 1 · Starter", '', '', "VIP 1 · Débutant", '', '', ''],
  ["Next: VIP 2", '', '', "Suivant : VIP 2", '', '', ''],
  ["Your benefits", '', '', "Vos avantages", '', '', ''],
  ["Daily profit boost", '', '', "Bonus gain quotidien", '', '', ''],
  ["Weekly salary", '', '', "Salaire hebdomadaire", '', '', ''],
  ["From VIP 2", '', '', "À partir de VIP 2", '', '', ''],
  ["1 token/day", '', '', "1 jeton/jour", '', '', ''],
  ["Priority support", '', '', "Assistance prioritaire", '', '', ''],
  ["From VIP 3", '', '', "À partir de VIP 3", '', '', ''],
  ["All levels", '', '', "Tous les niveaux", '', '', ''],
  ["Current", '', '', "Actuel", '', '', ''],
  ["VIP 2 · Silver", '', '', "VIP 2 · Argent", '', '', ''],
  ["VIP 3 · Gold", '', '', "VIP 3 · Or", '', '', ''],
  ["VIP 4 · Platinum", '', '', "VIP 4 · Platine", '', '', ''],
  ["VIP 5 · Diamond", '', '', "VIP 5 · Diamant", '', '', ''],
  ["Choco - Withdraw", '', '', "Choco - Retrait", '', '', ''],
  ["Available to withdraw", '', '', "Disponible pour retrait", '', '', ''],
  ["UGX", '', '', "FCFA", '', '', ''],
  ["Fee preview", '', '', "Aperçu des frais", '', '', ''],
  ["Withdrawal amount", '', '', "Montant du retrait", '', '', ''],
  ["Service fee (15%)", '', '', "Frais de service (15 %)", '', '', ''],
  ["Change", '', '', "Modifier", '', '', ''],
  ["Withdrawals are processed Monday to Saturday, 9:00 AM to 6:00 PM, usually within minutes.", '', '', "Les retraits sont traités du lundi au samedi, de 9 h à 18 h, généralement en quelques minutes.", '', '', ''],
  ["Enter withdrawal PIN", '', '', "Saisissez le code de retrait", '', '', ''],
  ["Forgot PIN?", '', '', "Code oublié ?", '', '', ''],
  ["Choco - Withdrawal PIN", '', '', "Choco - Code de retrait", '', '', ''],
  ["Set a 4-digit PIN", '', '', "Définissez un code à 4 chiffres", '', '', ''],
  ["You will enter this PIN every time you withdraw. Do not share it with anyone.", '', '', "Vous le saisirez à chaque retrait. Ne le partagez avec personne.", '', '', ''],
  ["New PIN", '', '', "Nouveau code", '', '', ''],
  ["Save PIN", '', '', "Enregistrer le code", '', '', ''],
  ["Open now", '', '', "Ouvert maintenant", '', '', ''],
  ["Last day to claim", '', '', "Dernier jour", '', '', ''],
  ["Opens soon", '', '', "Ouvre bientôt", '', '', ''],
  ["Claim now", '', '', "Réclamer", '', '', ''],
  ["Claimed this period", '', '', "Déjà réclamé", '', '', ''],
  ["Could not claim the salary", '', '', "Impossible de réclamer le salaire", '', '', ''],
  ["Salary claimed! +{0}", '', '', "Salaire réclamé ! +{0}", '', '', ''],
  ["My Products", '', '', "Mes produits", '', '', ''],
  ["My Points", '', '', "Mes points", '', '', ''],
  ["Payment completed! Credited to your balance.", '', '', "Paiement effectué ! Votre solde a été crédité.", '', '', ''],
  ["The payment did not complete.", '', '', "Le paiement n'a pas abouti.", '', '', ''],
  ["Instant · pay on the secure BankPay page", '', '', "Instantané · payez sur la page sécurisée BankPay", '', '', ''],
  ["You will open the secure BankPay page to pay with MTN or Airtel Mobile Money, then come back here. Never share your PIN.", '', '', "Vous ouvrirez la page sécurisée BankPay pour payer avec MTN ou Airtel Mobile Money, puis vous reviendrez ici. Ne partagez jamais votre code.", '', '', ''],
  ["Cashback pending", '', '', "Cashback en attente", '', '', ''],
  ["One cash-out at a time — once it is paid you can request the next.", '', '', "Un retrait à la fois : une fois payé, vous pouvez demander le suivant.", '', '', ''],
  ["Need help?", '', '', "Besoin d'aide ?", '', '', ''],
  ["Win cash and points every day", '', '', "Gagnez de l'argent et des points chaque jour", '', '', ''],
  ["Minutes", '', '', "=", '', '', ''],
  ["LIVE", '', '', "EN DIRECT", '', '', ''],
  ["Launching In", '', '', "Lancement dans", '', '', ''],
  ["Launch Date", '', '', "Date de lancement", '', '', ''],
  ["SOON", '', '', "BIENTÔT", '', '', ''],
  ["Transactions", '', '', "=", '', '', ''],
  ["Notifications", '', '', "=", '', '', ''],
  ["Promotions", '', '', "=", '', '', ''],
  ["Main", '', '', "Principal", '', '', ''],
  ["Points", '', '', "=", '', '', ''],
  ["Every day", '', '', "Chaque jour", '', '', ''],
  ["Within the total return", '', '', "Inclus dans le rendement total", '', '', ''],
  ["Instantly", '', '', "Instantané", '', '', ''],
  ["None", '', '', "Aucun", '', '', ''],
  ["Your full return has been paid out.", '', '', "Votre rendement total a été versé.", '', '', ''],
  ["Next payout", '', '', "Prochain versement", '', '', ''],
  ["Top prizes are limited to a few winners every day.", '', '', "Les gros lots sont réservés à quelques gagnants chaque jour.", '', '', ''],
  ["How to get tokens", '', '', "Comment obtenir des jetons", '', '', ''],
  ["Token codes shared by Choco", '', '', "Codes de jeton partagés par Choco", '', '', ''],
  ["Every 5 friends who buy: 1 token", '', '', "Tous les 5 amis qui achètent : 1 jeton", '', '', ''],
  ["Your reward was credited instantly to your account.", '', '', "Votre récompense a été créditée instantanément sur votre compte.", '', '', ''],
  ["Collect reward", '', '', "Récupérer la récompense", '', '', ''],
  ["Not this time", '', '', "Pas cette fois", '', '', ''],
  ["No prize on this spin. Come back tomorrow with a new token.", '', '', "Pas de lot cette fois. Revenez demain avec un nouveau jeton.", '', '', ''],
  ["You will need to sign in again to use your account.", '', '', "Vous devrez vous reconnecter pour utiliser votre compte.", '', '', ''],
  ["Pay with", '', '', "Payer avec", '', '', ''],
  ["Card", '', '', "Carte", '', '', ''],
  ["Continue", '', '', "Continuer", '', '', ''],
  ["Pay from your own app · follow the steps", '', '', "Payez depuis votre application · suivez les étapes", '', '', ''],
  ["Choose the amount, then follow the payment steps. Your balance updates once the payment is confirmed.", '', '', "Choisissez le montant, puis suivez les étapes de paiement. Votre solde se met à jour dès que le paiement est confirmé.", '', '', ''],
  ["You will get a prompt on your phone. Enter your mobile money PIN to approve. Never share your PIN.", '', '', "Vous recevrez une demande sur votre téléphone. Saisissez votre code Mobile Money pour valider. Ne partagez jamais votre code.", '', '', ''],
  ["You pay on the secure card page and come back here. Your balance updates automatically.", '', '', "Vous payez sur la page sécurisée de la carte, puis vous revenez ici. Votre solde se met à jour automatiquement.", '', '', ''],
  ["Deposit received", '', '', "Dépôt reçu", '', '', ''],
  ["Back to wallet", '', '', "Retour au portefeuille", '', '', ''],
  ["This recharge did not go through. It may have been cancelled, timed out or had insufficient funds. Your balance has not changed.", '', '', "Cette recharge n'a pas abouti. Elle a peut-être été annulée, a expiré ou le solde était insuffisant. Votre solde n'a pas changé.", '', '', ''],
  ["The payment has not been confirmed yet, and nothing is lost. If it goes through, your balance updates on its own, or check Transactions later.", '', '', "Le paiement n'est pas encore confirmé et rien n'est perdu. S'il aboutit, votre solde se met à jour tout seul, ou consultez Transactions plus tard.", '', '', ''],
  ["Withdrawals can be requested at any time of day.", '', '', "Les retraits peuvent être demandés à toute heure.", '', '', ''],
  ["Daily profit", '', '', "Gain quotidien", '', '', ''],
  ["Type", '', '', "=", '', '', ''],
  ["Date", '', '', "=", '', '', ''],
  ["Code", '', '', "=", '', '', ''],
  ["Commission rates", '', '', "Taux de commission", '', '', ''],
  ["Saved account", '', '', "Compte enregistré", '', '', ''],
  ["Add", '', '', "Ajouter", '', '', ''],
  ["Add another account", '', '', "Ajouter un autre compte", '', '', ''],
  ["Add your account", '', '', "Ajoutez votre compte", '', '', ''],
  ["Wave mobile network", '', '', "Réseau mobile Wave", '', '', ''],
  ["Wave account owner's name", '', '', "Nom du titulaire du compte Wave", '', '', ''],
  ["Must match the name registered on your Wave account.", '', '', "Doit correspondre au nom enregistré sur votre compte Wave.", '', '', ''],
  ["Mobile money number", '', '', "Numéro Mobile Money", '', '', ''],
  ["Account name", '', '', "Nom du compte", '', '', ''],
  ["Must match the name registered with your mobile money.", '', '', "Doit correspondre au nom enregistré sur votre compte Mobile Money.", '', '', ''],
  ["Save account", '', '', "Enregistrer le compte", '', '', ''],
  ["Extra team commission", '', '', "Commission d'équipe en plus", '', '', ''],
  ["Standard", '', '', "=", '', '', ''],
  ["Withdrawal limit", '', '', "Plafond de retrait", '', '', ''],
  ["Locked", '', '', "Verrouillé", '', '', ''],
  ["Unlocked", '', '', "Débloqué", '', '', ''],
  ["Salary claims", '', '', "Salaires à réclamer", '', '', ''],
  ["Next level", '', '', "Niveau suivant", '', '', ''],
  ["Top level", '', '', "Niveau maximum", '', '', ''],
  ["You are at the top", '', '', "Vous êtes au sommet", '', '', ''],
  ["Reached", '', '', "Atteint", '', '', ''],
  ["Enter the code from our channel to get a surprise bonus.", '', '', "Saisissez le code de notre chaîne pour recevoir un bonus surprise.", '', '', ''],
  ["Each code can be used once per member and may expire. Follow our channel for new codes.", '', '', "Chaque code ne peut être utilisé qu'une fois par membre et peut expirer. Suivez notre chaîne pour les nouveaux codes.", '', '', ''],
  ["News", '', '', "Actualités", '', '', ''],
  ["Message", '', '', "=", '', '', ''],
  ["Our daily lucky draw starts every day. Ten members win cash or points.", '', '', "Notre tirage quotidien a lieu chaque jour. Dix membres gagnent de l'argent ou des points.", '', '', ''],
  ["Delete this message?", '', '', "Supprimer ce message ?", '', '', ''],
  ["It will be removed from your inbox.", '', '', "Il sera retiré de votre boîte de réception.", '', '', ''],
  ["Each active product pays its daily profit automatically. Your orders show every payout.", '', '', "Chaque produit actif verse automatiquement son gain quotidien. Vos commandes affichent chaque versement.", '', '', ''],
  ["Most withdrawals are processed within minutes during the withdrawal hours shown on the Withdraw page.", '', '', "La plupart des retraits sont traités en quelques minutes pendant les heures de retrait indiquées sur la page Retrait.", '', '', ''],
  ["Enter a token code from our channel, buy a qualifying product, invite friends who buy, or redeem points.", '', '', "Saisissez un code de jeton de notre chaîne, achetez un produit éligible, invitez des amis qui achètent ou échangez vos points.", '', '', ''],
  ["Use \"Forgot password?\" on the login page. We will text you a 6-digit code.", '', '', "Utilisez « Mot de passe oublié ? » sur la page de connexion. Nous vous enverrons un code à 6 chiffres par SMS.", '', '', ''],
  ["Payments are processed by licensed mobile money providers and protected by your withdrawal PIN.", '', '', "Les paiements sont traités par des opérateurs Mobile Money agréés et protégés par votre code de retrait.", '', '', ''],
  ["Daily profit is paid automatically. Every order shows its payouts.", '', '', "Le gain quotidien est versé automatiquement. Chaque commande affiche ses versements.", '', '', ''],
  ["Each token is valid for one draw on the day it is activated.", '', '', "Chaque jeton est valable pour un tirage, le jour où il est activé.", '', '', ''],
  ["Service fee", '', '', "Frais de service", '', '', ''],
  ["Your balance is not enough for this withdrawal.", '', '', "Votre solde est insuffisant pour ce retrait.", '', '', ''],
  ["You withdraw", '', '', "Vous retirez", '', '', ''],
  ["Fee rates", '', '', "Tarifs des frais", '', '', ''],
  ["The fee depends on the amount you withdraw.", '', '', "Les frais dépendent du montant que vous retirez.", '', '', ''],
  ["Edit", '', '', "Modifier", '', '', ''],
  ["Edit profile", '', '', "Modifier le profil", '', '', ''],
  ["Spin", '', '', "Tourner", '', '', ''],
  ["Invite friends and earn on every purchase", '', '', "Invitez vos amis et gagnez sur chaque achat", '', '', ''],
  ["QR code to sign up with your invite link", '', '', "Code QR pour s'inscrire avec votre lien d'invitation", '', '', ''],
  ["QR code that opens the app", '', '', "Code QR qui ouvre l'application", '', '', ''],
  ["Remove photo", '', '', "Supprimer la photo", '', '', ''],
  ["Uploading…", '', '', "Envoi en cours…", '', '', ''],
  ["Photo updated", '', '', "Photo mise à jour", '', '', ''],
  ["Photo removed", '', '', "Photo supprimée", '', '', ''],
  ["Choose a picture from your phone. It is cropped to a square.", '', '', "Choisissez une image dans votre téléphone. Elle est recadrée en carré.", '', '', ''],
  ["That file is not a picture we can use. Choose a PNG, JPG or WebP image.", '', '', "Ce fichier n'est pas une image utilisable. Choisissez une image PNG, JPG ou WebP.", '', '', ''],
  ["Could not read that picture", '', '', "Impossible de lire cette image", '', '', ''],
  ["Name", '', '', "Nom", '', '', ''],
  ["Your name", '', '', "Votre nom", '', '', ''],
  ["Shown on your profile. Other members never see it.", '', '', "Affiché sur votre profil. Les autres membres ne le voient jamais.", '', '', ''],
  ["Enter your current PIN", '', '', "Saisissez votre code actuel", '', '', ''],
  ["Next", '', '', "Suivant", '', '', ''],
  ["Find the icon on your home screen.", '', '', "Retrouvez l'icône sur votre écran d'accueil.", '', '', ''],
  ["Purchase successful!", '', '', "Achat réussi !", '', '', ''],
  ["Default", '', '', "Par défaut", '', '', ''],
  ["No finished orders", '', '', "Aucune commande terminée", '', '', ''],
  ["Completed orders show up here.", '', '', "Les commandes terminées s'affichent ici.", '', '', ''],
  ["Lucky users win every day!", '', '', "Des chanceux gagnent chaque jour !", '', '', ''],
  ["No winners yet today. Be the first!", '', '', "Pas encore de gagnant aujourd'hui. Soyez le premier !", '', '', ''],
  ["Nothing here yet", '', '', "Rien ici pour l'instant", '', '', ''],
  ["Money", '', '', "Argent", '', '', ''],
  ["Welcome gift", '', '', "Cadeau de bienvenue", '', '', ''],
  ["Points exchanged for cash", '', '', "Points échangés en argent", '', '', ''],
  ["Withdrawal: Processing", '', '', "Retrait : en cours", '', '', ''],
  ["Withdrawal: Success", '', '', "Retrait : réussi", '', '', ''],
  ["Withdrawal: Failed, refunded", '', '', "Retrait : échoué, remboursé", '', '', ''],
  ["Withdrawal: Failed, refund pending", '', '', "Retrait : échoué, remboursement en cours", '', '', ''],
  ["Withdrawal: Failed", '', '', "Retrait : échoué", '', '', ''],
  ["Deposit: Processing", '', '', "Dépôt : en cours", '', '', ''],
  ["Deposit: Success", '', '', "Dépôt : réussi", '', '', ''],
  ["Deposit: Failed", '', '', "Dépôt : échoué", '', '', ''],
  ["Balance adjustment", '', '', "Ajustement du solde", '', '', ''],
  ["Delete account", '', '', "Supprimer le compte", '', '', ''],
  ["Remove this payout account?", '', '', "Supprimer ce compte de retrait ?", '', '', ''],
  ["Add the account where we send your money.", '', '', "Ajoutez le compte où nous envoyons votre argent.", '', '', ''],
  ["Send my money to", '', '', "Envoyer mon argent sur", '', '', ''],
  ["Bank account", '', '', "Compte bancaire", '', '', ''],
  ["Bank", '', '', "Banque", '', '', ''],
  ["Choose your bank", '', '', "Choisissez votre banque", '', '', ''],
  ["Choose your bank.", '', '', "Choisissez votre banque.", '', '', ''],
  ["Search bank", '', '', "Rechercher une banque", '', '', ''],
  ["Account number", '', '', "Numéro de compte", '', '', ''],
  ["Bank account number", '', '', "Numéro de compte bancaire", '', '', ''],
  ["Must match the name on your bank account.", '', '', "Doit correspondre au nom sur votre compte bancaire.", '', '', ''],
  ["No bank matches your search.", '', '', "Aucune banque ne correspond à votre recherche.", '', '', ''],
  ["Enter a valid bank account number.", '', '', "Entrez un numéro de compte bancaire valide.", '', '', ''],
  ["{0} banks in Uganda", '', '', "{0} banques en Ouganda", '', '', ''],
  ["Bank withdrawals are not available right now. Choose a mobile money account.", '', '', "Les retraits vers une banque ne sont pas disponibles pour le moment. Choisissez un compte Mobile Money.", '', '', ''],
  ["The app is already installed", '', '', "L'application est déjà installée", '', '', ''],
  ["Installing. Look for the icon on your home screen.", '', '', "Installation en cours. Cherchez l'icône sur votre écran d'accueil.", '', '', ''],
  ["Tap Share, then Add to Home Screen", '', '', "Touchez Partager, puis Sur l'écran d'accueil", '', '', ''],
  ["Install from Chrome", '', '', "Installer depuis Chrome", '', '', ''],
  ["Open this page in Chrome, then tap Install now. If it is already open in Chrome, tap the three dots and choose Install app.", '', '', "Ouvrez cette page dans Chrome, puis touchez Installer. Si elle est déjà ouverte dans Chrome, touchez les trois points et choisissez Installer l'application.", '', '', ''],
  ["Open in Chrome", '', '', "Ouvrir dans Chrome", '', '', ''],
  ["Share with friends", '', '', "Partager avec des amis", '', '', ''],
  ["Join me on", '', '', "Rejoignez-moi sur", '', '', ''],
  ["Copy link", '', '', "Copier le lien", '', '', ''],
  ["Username", '', '', "Nom d'utilisateur", '', '', ''],
  ["Username or phone number", '', '', "Nom d'utilisateur ou téléphone", '', '', ''],
  ["Username or number", '', '', "Nom ou numéro", '', '', ''],
  ["Choose a username", '', '', "Choisissez un nom d'utilisateur", '', '', ''],
  ["4 to 15 letters and numbers. This is also your invite code.", '', '', "4 à 15 lettres et chiffres. C'est aussi votre code d'invitation.", '', '', ''],
  ["Use 4 to 15 letters and numbers for the username, starting with a letter.", '', '', "Le nom d'utilisateur doit avoir 4 à 15 lettres et chiffres et commencer par une lettre.", '', '', ''],
  ["That username cannot be used. Choose another one.", '', '', "Ce nom d'utilisateur ne peut pas être utilisé. Choisissez-en un autre.", '', '', ''],
  ["That username is already taken. Choose another one.", '', '', "Ce nom d'utilisateur est déjà pris. Choisissez-en un autre.", '', '', ''],
  ["Enter your username or phone number.", '', '', "Saisissez votre nom d'utilisateur ou votre numéro.", '', '', ''],
  ["Incorrect username, phone number or password.", '', '', "Nom d'utilisateur, numéro ou mot de passe incorrect.", '', '', ''],
  ["Acceptance", '', '', "Acceptation", '', '', ''],
  ["Add account", '', '', "Ajouter un compte", '', '', ''],
  ["All marked as read", '', '', "Tout est marqué comme lu", '', '', ''],
  ["Buy a product to start earning every day.", '', '', "Achetez un produit pour gagner chaque jour.", '', '', ''],
  ["Changes", '', '', "Modifications", '', '', ''],
  ["Check your connection and try again.", '', '', "Vérifiez votre connexion et réessayez.", '', '', ''],
  ["Choose Add to Home screen in your browser menu", '', '', "Choisissez Ajouter à l'écran d'accueil dans le menu de votre navigateur", '', '', ''],
  ["Code copied", '', '', "Code copié", '', '', ''],
  ["Confirm your new PIN", '', '', "Confirmez votre nouveau PIN", '', '', ''],
  ["Could not check in. Please try again.", '', '', "Impossible de pointer. Veuillez réessayer.", '', '', ''],
  ["Could not complete the purchase", '', '', "Impossible de terminer l'achat", '', '', ''],
  ["Could not delete the message", '', '', "Impossible de supprimer le message", '', '', ''],
  ["Could not exchange points", '', '', "Impossible d'échanger les points", '', '', ''],
  ["Could not load", '', '', "Chargement impossible", '', '', ''],
  ["Could not redeem this reward", '', '', "Impossible d'échanger cette récompense", '', '', ''],
  ["Could not remove the account.", '', '', "Impossible de supprimer le compte.", '', '', ''],
  ["Could not save", '', '', "Enregistrement impossible", '', '', ''],
  ["Could not save the PIN", '', '', "Impossible d'enregistrer le PIN", '', '', ''],
  ["Could not save the QR code", '', '', "Impossible d'enregistrer le code QR", '', '', ''],
  ["Could not save your account.", '', '', "Impossible d'enregistrer votre compte.", '', '', ''],
  ["Could not spin. Please try again.", '', '', "Impossible de tourner la roue. Veuillez réessayer.", '', '', ''],
  ["Could not update", '', '', "Mise à jour impossible", '', '', ''],
  ["Eligibility", '', '', "Conditions requises", '', '', ''],
  ["Enter your new PIN", '', '', "Saisissez votre nouveau PIN", '', '', ''],
  ["Exchanging…", '', '', "Échange en cours…", '', '', ''],
  ["Fair use", '', '', "Usage loyal", '', '', ''],
  ["How we use it", '', '', "Comment nous les utilisons", '', '', ''],
  ["Install", '', '', "Installer", '', '', ''],
  ["Instant · approve on your phone", '', '', "Instantané · validez sur votre téléphone", '', '', ''],
  ["Link copied", '', '', "Lien copié", '', '', ''],
  ["Member", '', '', "Membre", '', '', ''],
  ["Members could not be loaded.", '', '', "Les membres n'ont pas pu être chargés.", '', '', ''],
  ["Message deleted", '', '', "Message supprimé", '', '', ''],
  ["Messages about your deposits, rewards and account will show up here.", '', '', "Les messages sur vos dépôts, récompenses et votre compte s'afficheront ici.", '', '', ''],
  ["No active orders", '', '', "Aucune commande en cours", '', '', ''],
  ["No payout account yet", '', '', "Aucun compte de retrait", '', '', ''],
  ["No payouts yet.", '', '', "Aucun gain versé pour le moment.", '', '', ''],
  ["No transactions yet", '', '', "Aucune transaction", '', '', ''],
  ["Open", '', '', "Ouvrir", '', '', ''],
  ["Payments", '', '', "Paiements", '', '', ''],
  ["Payout account saved", '', '', "Compte de retrait enregistré", '', '', ''],
  ["Please add a payout account before withdrawing.", '', '', "Ajoutez un compte de retrait avant de retirer.", '', '', ''],
  ["Please check back soon.", '', '', "Revenez bientôt.", '', '', ''],
  ["Points are not available", '', '', "Les points ne sont pas disponibles", '', '', ''],
  ["Points exchange is switched off right now.", '', '', "L'échange de points est désactivé pour le moment.", '', '', ''],
  ["Prize draw", '', '', "Tirage au sort", '', '', ''],
  ["Profile saved", '', '', "Profil enregistré", '', '', ''],
  ["QR code", '', '', "Code QR", '', '', ''],
  ["QR saved", '', '', "Code QR enregistré", '', '', ''],
  ["Quick access", '', '', "Accès rapide", '', '', ''],
  ["Redeemed!", '', '', "Échangé !", '', '', ''],
  ["Redeeming…", '', '', "Échange en cours…", '', '', ''],
  ["Reference copied", '', '', "Référence copiée", '', '', ''],
  ["Set your withdrawal PIN first.", '', '', "Définissez d'abord votre PIN de retrait.", '', '', ''],
  ["Sharing", '', '', "Partage", '', '', ''],
  ["TRC20 (Tron) network only. Any other network permanently loses the funds.", '', '', "Réseau TRC20 (Tron) uniquement. Sur tout autre réseau, les fonds sont définitivement perdus.", '', '', ''],
  ["That token could not be used", '', '', "Ce jeton n'a pas pu être utilisé", '', '', ''],
  ["The Lucky Draw is paused", '', '', "Le Tirage chanceux est en pause", '', '', ''],
  ["The prize list is not available yet.", '', '', "La liste des prix n'est pas encore disponible.", '', '', ''],
  ["The two PINs do not match. Try again.", '', '', "Les deux PIN ne correspondent pas. Réessayez.", '', '', ''],
  ["Token activated. Spin the wheel!", '', '', "Jeton activé. Tournez la roue !", '', '', ''],
  ["What we collect", '', '', "Ce que nous recueillons", '', '', ''],
  ["Winners could not be loaded.", '', '', "Les gagnants n'ont pas pu être chargés.", '', '', ''],
  ["Withdrawal PIN saved", '', '', "PIN de retrait enregistré", '', '', ''],
  ["Withdrawals are locked for a short time after too many wrong PINs. Try again later.", '', '', "Les retraits sont bloqués un court moment après trop de PIN incorrects. Réessayez plus tard.", '', '', ''],
  ["You have reached the highest level.", '', '', "Vous avez atteint le niveau le plus élevé.", '', '', ''],
  ["You need a token to spin. Enter one above.", '', '', "Il vous faut un jeton pour tourner la roue. Saisissez-en un ci-dessus.", '', '', ''],
  ["Your account", '', '', "Votre compte", '', '', ''],
  ["Your choices", '', '', "Vos choix", '', '', ''],
  ["Your deposits, orders and rewards will show up here.", '', '', "Vos dépôts, commandes et récompenses s'afficheront ici.", '', '', ''],
  ["WhatsApp Chat", '', '', "Discussion WhatsApp", '', '', ''],
  ["Our team replies every day.", '', '', "Notre équipe répond tous les jours.", '', '', ''],
// ---- CHOCO ROWS END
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
  ["Join the {0} app, invest in a product and earn every day. Invite your friends and earn commissions.", '', '', "Rejoignez l'application {0}, investissez dans un produit et gagnez chaque jour. Invitez vos amis et gagnez des commissions.", '', '', ''],
  ["Welcome to the {0} Investment Returns app!", '', '', "Bienvenue sur l'application de rendements d'investissement {0} !", '', '', ''],
  ["Active ({0})", '', '', "Actifs ({0})", '', '', ''],
  ["Finished ({0})", '', '', "Terminés ({0})", '', '', ''],
  ["Includes +{0}% from your VIP level.", '', '', "Inclut +{0} % de votre niveau VIP.", '', '', ''],
  ["Invite Code: {0}", '', '', "Code d'invitation : {0}", '', '', ''],
  ["Next: VIP {0}", '', '', "Suivant : VIP {0}", '', '', ''],
  ["Up to {0}% commission on level 1.", '', '', "Jusqu'à {0} % de commission au niveau 1.", '', '', ''],
  ["Daily check-in, day {0}", '', '', "Pointage quotidien, jour {0}", '', '', ''],
  ["Minimum withdrawal is {0}", '', '', "Le retrait minimum est de {0}", '', '', ''],
  ["Checked in! +{0}", '', '', "Pointage effectué ! +{0}", '', '', ''],
  ["Exchanged {0} P for {1}", '', '', "{0} P échangés contre {1}", '', '', ''],
  ["{0} days · Daily {1}", '', '', "{0} jours · {1} par jour", '', '', ''],
  // [english template, lg, sw, fr, rw, nyn]
  ['About {0}', 'Ku {0}', 'Kuhusu {0}', 'À propos de {0}', 'Ibyerekeye {0}', 'Ahabwa {0}', 'ስለ {0}'],
  ['Get the {0} app', 'Funa pulogulaamu ya {0}', 'Pata programu ya {0}', "Obtenez l'application {0}", 'Kura porogaramu ya {0}', 'Tunga porogaraamu ya {0}', 'የ{0} መተግበሪያውን ያግኙ'],
  ['Your login password is used to sign in to your {0} account.', "Ekisumuluzo kyo eky'okuyingira kikozesebwa okuyingira mu akawunti yo ya {0}.", 'Nenosiri lako la kuingia hutumika kuingia katika akaunti yako ya {0}.', 'Votre mot de passe de connexion sert à vous connecter à votre compte {0}.', 'Ijambobanga ryawe ryo kwinjira rikoreshwa kwinjira mu konti yawe ya {0}.', "Ekisumuruzo kyaawe ky'okutaaha nikikozesibwa kutaaha omu akaunti yaawe ya {0}.", 'የመግቢያ የይለፍ ቃልዎ ወደ {0} መለያዎ ለመግባት ያገለግላል።'],
  ['{0} lets you invest in a range of products with daily income and a 3-level referral program.', '{0} kikusobozesa okuteeka ssente mu byamaguzi bya ngeri nnyingi n’ssente za buli lunaku n’enteekateeka y’okuyita ey’emitendera 3.', '{0} inakuwezesha kuwekeza katika bidhaa mbalimbali na mapato ya kila siku na mpango wa mialiko wa ngazi 3.', '{0} vous permet d’investir dans une gamme de produits avec un revenu quotidien et un programme de parrainage à 3 niveaux.', '{0} ituma ushobora gushora mu bicuruzwa bitandukanye ufite inyungu za buri munsi na gahunda yo gutumira y’inzego 3.', '{0} nikikureetera okuteeramu sente omu byamaguzi bya miringo mingi n’esente za buri izooba n’enteekateeka y’okweta ey’emirengo 3.', '{0} በዕለታዊ ገቢና በ3 ደረጃ የግብዣ ፕሮግራም በተለያዩ ምርቶች ላይ ኢንቨስት እንዲያደርጉ ያስችልዎታል።'],
  ['Fee: {0}%.', "Ssente z'obuweereza: {0}%.", 'Ada: {0}%.', 'Frais : {0} %.', 'Amafaranga ya serivisi: {0}%.', "Sente z'obuheereza: {0}%.", 'ክፍያ፡ {0}%።'],
  ['Fee: {0}%', "Ssente z'obuweereza: {0}%", 'Ada: {0}%', 'Frais : {0} %', 'Amafaranga ya serivisi: {0}%', "Sente z'obuheereza: {0}%", 'ክፍያ፡ {0}%'],
  ['LV{0} = {1}%', 'Omutendera {0} = {1}%', 'Ngazi {0} = {1}%', 'Niveau {0} = {1} %', 'Urwego {0} = {1}%', 'Omurengo {0} = {1}%', 'ደረጃ {0} = {1}%'],
  ['{0} Members', 'Abantu {0}', 'Wanachama {0}', '{0} membres', 'Abanyamuryango {0}', 'Abantu {0}', '{0} አባላት'],
  ['Joined {0}', 'Yeegatta {0}', 'Alijiunga {0}', 'Inscrit le {0}', 'Yinjiye {0}', 'Yaayegaitaho {0}', 'የተቀላቀለው {0}'],
  ['New Balance: {0}', 'Ssente Empya: {0}', 'Salio Jipya: {0}', 'Nouveau solde : {0}', 'Amafaranga mashya: {0}', 'Sente Ensya: {0}', 'አዲስ ቀሪ ሂሳብ፡ {0}'],
  ['ID: {0}', 'Nnamba: {0}', 'Kitambulisho: {0}', 'Identifiant : {0}', 'Nimero: {0}', 'Enamba: {0}', 'መለያ ቁጥር፡ {0}'],
  ['Minimum deposit amount: {0}', 'Ssente ezisembayo obutono okuteeka: {0}', 'Kiasi cha chini cha kuweka: {0}', 'Montant minimum de recharge : {0}', 'Ingano ntoya yo kubitsa: {0}', 'Sente ezirikukira obukye okuta: {0}', 'ዝቅተኛው የገቢ መጠን፡ {0}'],
  ['Check In · {0}', 'Okukyalira · {0}', 'Kuhudhuria · {0}', 'Pointage · {0}', 'Kwiyandikisha · {0}', 'Okwoleka · {0}', 'ተመዝግበው ይግቡ · {0}'],
  ['Check in once every day (resets at midnight) to keep your streak and earn {0} each time.', 'Kyalira omulundi gumu buli lunaku (kuddamu ku ttumbi) okukuuma olukalala lwo n’ofune {0} buli mulundi.', 'Hudhuria mara moja kila siku (inarudia usiku wa manane) ili kuendeleza mfululizo wako na kupata {0} kila mara.', 'Pointez une fois par jour (réinitialisé à minuit) pour conserver votre série et gagner {0} à chaque fois.', 'Iyandikishe rimwe ku munsi (bisubirana saa sita z’ijoro) kugira ngo ukomeze urukurikirane rwawe kandi wunguke {0} igihe cyose.', 'Yoleka omurundi gumwe buri izooba (nikugarukamu aha kiro) kurindira orukurato rwaawe kandi otunge {0} buri murundi.', 'ተከታታይ ቀንዎን ለማስቀጠል እና በየጊዜው {0} ለማግኘት በየቀኑ አንድ ጊዜ ተመዝግበው ይግቡ (በእኩለ ሌሊት ይታደሳል)።'],
  ['Withdraw time: {0} to {1}.', 'Ebiseera by’okuggyamu ssente: {0} okutuuka {1}.', 'Muda wa kutoa pesa: {0} hadi {1}.', 'Heures de retrait : de {0} à {1}.', 'Igihe cyo kubikuza: {0} kugeza {1}.', 'Obwire bw’okwihamu sente: {0} kuhika {1}.', 'ገንዘብ የሚወጣበት ሰዓት፡ ከ{0} እስከ {1}።'],
  ['Amounts must be a multiple of {0} — for example {1}.', 'Omuwendo gulina kuba gwa {0} — okugeza {1}.', 'Kiasi kinapaswa kuwa kizidishi cha {0} — kwa mfano {1}.', 'Les montants doivent être un multiple de {0} — par exemple {1}.', 'Ingano igomba kuba umubare ushobora kugabanywa na {0} — urugero {1}.', 'Omuhendo gushemereire kuba gwa {0} — nk’oku {1}.', 'መጠኖች የ{0} ብዜት መሆን አለባቸው — ለምሳሌ {1}።'],
  ['Withdrawal amounts should be between {0} and {1}.', 'Ssente z’okuggyamu zirina kuba wakati wa {0} ne {1}.', 'Kiasi cha kutoa kinapaswa kuwa kati ya {0} na {1}.', 'Les montants de retrait doivent être compris entre {0} et {1}.', 'Ingano yo kubikuza igomba kuba iri hagati ya {0} na {1}.', 'Sente z’okwihamu zishemereire kuba hagati ya {0} na {1}.', 'የሚወጣው መጠን በ{0} እና {1} መካከል መሆን አለበት።'],
  ['One cash-out at a time — once it is paid you can request the next. Up to {0} per day.', 'Okuggyamu kumu kkumu — nga kusasuddwa osobola okusaba okuddako. Okutuuka ku {0} olunaku.', 'Kutoa pesa moja kwa wakati — baada ya kulipwa unaweza kuomba kingine. Hadi {0} kwa siku.', 'Un retrait à la fois — une fois payé, vous pouvez demander le suivant. Jusqu’à {0} par jour.', 'Kubikuza rimwe gusa — iyo bimaze kwishyurwa ushobora gusaba ibikurikira. Kugeza kuri {0} ku munsi.', 'Okwihamu rumwe — ku kushashwirwe nobaasa kushaba okundi. Kuhika aha {0} aha izooba.', 'አንድ ጊዜ አንድ ገንዘብ ማውጣት — ከተከፈለ በኋላ ቀጣዩን መጠየቅ ይችላሉ። በቀን እስከ {0}።'],
  ['{0} spins available', 'Okuzungusa {0} kuliwo', 'Mizungusho {0} inapatikana', '{0} tours disponibles', 'Kuzunguza {0} gurahari', 'Okuzengurutsa {0} kuriho', '{0} ዙሮች ይገኛሉ'],
  ['Phone number must start with 0 and be {0} digits', 'Ennamba ya ssimu erina kutandika ne 0 n’eba ya nnamba {0}', 'Namba ya simu inapaswa kuanza na 0 na kuwa tarakimu {0}', 'Le numéro de téléphone doit commencer par 0 et compter {0} chiffres', 'Nimero ya telefone igomba gutangira na 0 kandi ibe imibare {0}', 'Enamba ya esimu ishemereire kutandika na 0 kandi kuba ya namba {0}', 'ስልክ ቁጥሩ በ0 መጀመርና {0} አሃዞች መሆን አለበት'],
  ['Your payment number ({0})', 'Ennamba yo ey’okusasula ({0})', 'Namba yako ya malipo ({0})', 'Votre numéro de paiement ({0})', 'Nimero yawe yo kwishyura ({0})', 'Enamba yaawe y’okushashura ({0})', 'የእርስዎ የመክፈያ ቁጥር ({0})'],
  ['Support hours: {0}', 'Ebiseera by’obuyambi: {0}', 'Saa za msaada: {0}', "Heures d'assistance : {0}", 'Amasaha ya serivisi: {0}', 'Obwire bw’obuhwezi: {0}', 'የድጋፍ ሰዓቶች፡ {0}'],
  // The deposit-status screen's own step 1 (a live amount + phone number in
  // one sentence) -- same "translate the words, copy {0}/{1} verbatim" rule
  // as every other template here. French/Swahili only for now; see the
  // LANG_ROWS comment above this same screen's status titles for why the
  // three Bantu columns are left blank rather than guessed on this one.
  ['A payment request for {0} has been sent to {1}.', '', 'Ombi la malipo la {0} limetumwa kwa {1}.', 'Une demande de paiement de {0} a été envoyée à {1}.', '', '', 'የ{0} የክፍያ ጥያቄ ወደ {1} ተልኳል።'],
  // Popup messages carrying a figure. Same rule as every template
  // here: only the words translate, and whatever {0} captured -- an
  // amount, a percentage, a time, a product name -- is copied across
  // verbatim.
  ['Check-in successful ✓', 'Okukyalira kugenze bulungi ✓', 'Kuhudhuria kumefanikiwa ✓', 'Pointage réussi ✓', 'Kwiyandikisha byagenze neza ✓', 'Okwoleka kugyenzire gye ✓', 'ተመዝግቦ መግባት ተሳክቷል ✓'],
  ['Registration successful ✓', 'Okwewandiisa kugenze bulungi ✓', 'Usajili umefanikiwa ✓', 'Inscription réussie ✓', 'Kwiyandikisha byagenze neza ✓', 'Okuhandiikwa kwagenze gye ✓', 'ምዝገባ ተሳክቷል ✓'],
  ['Withdraw must be a multiple of {0}. Try {1} or {2}.', 'Okuggyamu kulina kuba kwa {0}. Gezaako {1} oba {2}.', 'Kutoa pesa lazima kiwe kizidishi cha {0}. Jaribu {1} au {2}.', 'Le retrait doit être un multiple de {0}. Essayez {1} ou {2}.', 'Kubikuza bigomba kuba umubare ushobora kugabanywa na {0}. Gerageza {1} cyangwa {2}.', 'Okwihamu kushemereire kuba kwa {0}. Gyezaho {1} nari {2}.', 'የሚወጣው መጠን የ{0} ብዜት መሆን አለበት። {1} ወይም {2} ይሞክሩ።'],
  ['Withdraw is open from {0} to {1}. Please come back then.', 'Okuggyamu ssente kuggulwa okuva ku {0} okutuuka {1}. Ddamu okomewo mu budde obwo.', 'Kutoa pesa kunapatikana kuanzia {0} hadi {1}. Tafadhali rudi wakati huo.', 'Le retrait est ouvert de {0} à {1}. Merci de revenir à ce moment-là.', 'Kubikuza bifungura kuva {0} kugeza {1}. Ongera ugaruke icyo gihe.', 'Okwihamu sente nikwigurwa kuruga aha {0} kuhika {1}. Ogaruke omu bwire obu.', 'ገንዘብ ማውጣት ከ{0} እስከ {1} ክፍት ነው። እባክዎ በዚያን ጊዜ ይመለሱ።'],
  ['Withdraw of {0} is processing. You will receive {1} after the {2}% charge.', 'Okuggyamu {0} kukolebwako. Ojja kufuna {1} oluvannyuma lw\'ossente z\'obuweereza eza {2}%.', 'Kutoa {0} kunashughulikiwa. Utapokea {1} baada ya ada ya {2}%.', 'Le retrait de {0} est en cours. Vous recevrez {1} après les frais de {2} %.', 'Kubikuza {0} birimo gutunganywa. Uzabona {1} nyuma y\'amafaranga ya serivisi ya {2}%.', 'Okwihamu {0} nikukorwaho. Noija kutunga {1} bwanyima ya sente z\'obuheereza eza {2}%.', 'የ{0} ገንዘብ ማውጣት በመከናወን ላይ ነው። ከ{2}% ክፍያ በኋላ {1} ይቀበላሉ።'],
  ['{0} is now running. You will find it under My Products.', '{0} kitandise. Ojja kukisanga mu Byamaguzi Byange.', '{0} sasa inaendelea. Utaipata chini ya Bidhaa Zangu.', '{0} est maintenant actif. Vous le trouverez dans Mes produits.', '{0} ubu birakora. Uzabisanga muri Ibicuruzwa Byanjye.', '{0} kitandikire. Noija kukishanga omu Byamaguzi Byangye.', '{0} አሁን እየሰራ ነው። በ«የእኔ ምርቶች» ስር ያገኙታል።'],
  ['Already installed, or your browser doesn\'t support installing {0}.', 'Eteekeddwawo dda, oba browser yo teteeka {0}.', 'Tayari imesakinishwa, au kivinjari chako hakiruhusu kusakinisha {0}.', 'Déjà installée, ou votre navigateur ne permet pas d\'installer {0}.', 'Yamaze gushyirwaho, cyangwa mushakisha wawe ntiyemera gushyiraho {0}.', 'Eteirweho, nari browser yaawe teine bushoboorozi bw\'okuteeraho {0}.', 'አስቀድሞ ተጭኗል፣ ወይም አሳሽዎ {0} መጫንን አይደግፍም።'],
  ['{0} paid', '', '', '{0} payé', '', '', '{0} ተከፍሏል'],
  ['{0} Days', '', '', '{0} jours', '', '', '{0} ቀናት'],
  ['Progress: {0} / {1}', '', '', 'Progression : {0} / {1}', '', '', 'እድገት፡ {0} / {1}'],
  ['Enter at least {0} and the mobile money number to charge.', '', '', 'Saisissez au moins {0} et le numéro Mobile Money à débiter.', '', '', 'ቢያንስ {0} እና የሚከፈልበትን የሞባይል ገንዘብ ቁጥር ያስገቡ።'],
  ['At least {0}.', '', '', 'Au moins {0}.', '', '', 'ቢያንስ {0}።'],
  ['1 USDT = {0} · you will receive', '', '', '1 USDT = {0} · vous recevrez', '', '', '1 USDT = {0} · የሚቀበሉት'],
  ['Minimum {0} (about {1} USDT). Enter it and tap Get payment amount. You are given an exact amount with extra digits that belong only to you.', '', '', 'Minimum {0} (environ {1} USDT). Saisissez-le et touchez « Obtenir le montant à payer ». Vous recevez un montant exact avec des chiffres supplémentaires qui vous sont propres.', '', '', 'ዝቅተኛው {0} (ወደ {1} USDT)። ያስገቡትና «የክፍያ መጠን ያግኙ» ን ይንኩ። የእርስዎ ብቻ የሆኑ ተጨማሪ አሃዞች ያሉት ትክክለኛ መጠን ይሰጥዎታል።'],
  ['Minimum {0}. Review the fee and the amount you will receive before confirming. Use a multiple of {1}.', '', '', 'Minimum {0}. Vérifiez les frais et le montant que vous recevrez avant de confirmer. Utilisez un multiple de {1}.', '', '', 'ዝቅተኛው {0}። ከማረጋገጥዎ በፊት ክፍያውን እና የሚቀበሉትን መጠን ይመልከቱ። የ{1} ብዜት ይጠቀሙ።'],
  ['Protect your {0} account with a new password.', '', '', 'Protégez votre compte {0} avec un nouveau mot de passe.', '', '', '{0} መለያዎን በአዲስ የይለፍ ቃል ይጠብቁ።'],
  ['Check in once each day to earn {0}.', '', '', 'Pointez une fois par jour pour gagner {0}.', '', '', '{0} ለማግኘት በየቀኑ አንድ ጊዜ ተመዝግበው ይግቡ።'],
  ['Minimum recharge {0}. Minimum withdraw {1}, a {2}% fee applies. Referral commission is paid once, after the first confirmed recharge: Level 1 {3}%, Level 2 {4}%, Level 3 {5}%.', '', '', 'Recharge minimum {0}. Retrait minimum {1}, des frais de {2} % s\'appliquent. La commission de parrainage est versée une seule fois, après la première recharge confirmée : niveau 1 {3} %, niveau 2 {4} %, niveau 3 {5} %.', '', '', 'ዝቅተኛ ሂሳብ መሙላት {0}። ዝቅተኛ ገንዘብ ማውጣት {1}፣ {2}% ክፍያ ይከፈላል። የግብዣ ኮሚሽን የሚከፈለው ከመጀመሪያው የተረጋገጠ ሂሳብ መሙላት በኋላ አንድ ጊዜ ነው፡ ደረጃ 1 {3}%፣ ደረጃ 2 {4}%፣ ደረጃ 3 {5}%።'],
  ['{0} Jan {1} at {2}', '', '', '{0} janv. {1} à {2}', '', '', '{0} ጃንዋሪ {1}፣ {2}'],
  ['{0} Feb {1} at {2}', '', '', '{0} févr. {1} à {2}', '', '', '{0} ፌብሩዋሪ {1}፣ {2}'],
  ['{0} Mar {1} at {2}', '', '', '{0} mars {1} à {2}', '', '', '{0} ማርች {1}፣ {2}'],
  ['{0} Apr {1} at {2}', '', '', '{0} avr. {1} à {2}', '', '', '{0} ኤፕሪል {1}፣ {2}'],
  ['{0} May {1} at {2}', '', '', '{0} mai {1} à {2}', '', '', '{0} ሜይ {1}፣ {2}'],
  ['{0} Jun {1} at {2}', '', '', '{0} juin {1} à {2}', '', '', '{0} ጁን {1}፣ {2}'],
  ['{0} Jul {1} at {2}', '', '', '{0} juil. {1} à {2}', '', '', '{0} ጁላይ {1}፣ {2}'],
  ['{0} Aug {1} at {2}', '', '', '{0} août {1} à {2}', '', '', '{0} ኦገስት {1}፣ {2}'],
  ['{0} Sep {1} at {2}', '', '', '{0} sept. {1} à {2}', '', '', '{0} ሴፕቴምበር {1}፣ {2}'],
  ['{0} Oct {1} at {2}', '', '', '{0} oct. {1} à {2}', '', '', '{0} ኦክቶበር {1}፣ {2}'],
  ['{0} Nov {1} at {2}', '', '', '{0} nov. {1} à {2}', '', '', '{0} ኖቬምበር {1}፣ {2}'],
  ['{0} Dec {1} at {2}', '', '', '{0} déc. {1} à {2}', '', '', '{0} ዲሴምበር {1}፣ {2}'],
  ['Term {0} Days', '', '', 'Durée {0} jours', '', '', 'ጊዜ {0} ቀናት'],
  ['You need {0} to claim this, you have {1}.', '', '', 'Il vous faut {0} pour réclamer ceci, vous avez {1}.', '', '', 'ይህን ለመጠየቅ {0} ያስፈልግዎታል፣ ያለዎት {1} ነው።'],
  ['Bought {0} for {1}', '', '', '{0} acheté pour {1}', '', '', '{0} በ{1} ተገዝቷል'],
  ['Amount is too large (max {0}).', '', '', 'Le montant est trop élevé (max. {0}).', '', '', 'መጠኑ በጣም ትልቅ ነው (ከፍተኛ {0})።'],
  ['Minimum amount is {0}', '', '', 'Le montant minimum est de {0}', '', '', 'ዝቅተኛው መጠን {0} ነው'],
  ['Minimum amount is {0} (about {1} USDT)', '', '', 'Le montant minimum est de {0} (environ {1} USDT)', '', '', 'ዝቅተኛው መጠን {0} ነው (ወደ {1} USDT)'],
  ['Too many wrong Trade Password attempts. Try again in {0} minute{1}.', '', '', 'Trop de tentatives erronées du mot de passe de transaction. Réessayez dans {0} minute{1}.', '', '', 'ብዙ የተሳሳቱ የግብይት የይለፍ ቃል ሙከራዎች። ከ{0} ደቂቃ{1} በኋላ እንደገና ይሞክሩ።'],
  ['Minimum withdraw is {0}', '', '', 'Le retrait minimum est de {0}', '', '', 'ዝቅተኛው የገንዘብ ማውጫ {0} ነው'],
  ['You can save up to {0} withdrawal accounts. Remove one first.', '', '', 'Vous pouvez enregistrer jusqu\'à {0} comptes de retrait. Supprimez-en un d\'abord.', '', '', 'እስከ {0} የገንዘብ ማውጫ መለያዎች ማስቀመጥ ይችላሉ። መጀመሪያ አንዱን ያስወግዱ።'],
  ['Check the name and {0} above. Your payout goes to this linked wallet.', '', '', 'Vérifiez le nom et {0} ci-dessus. Votre retrait est versé sur ce portefeuille lié.', '', '', 'ከላይ ያለውን ስም እና {0} ያረጋግጡ። ክፍያዎ ወደዚህ የተያያዘ ቦርሳ ይሄዳል።'],
  ['{0} is now running. See it in My Assets below Daily Check-in.', '', '', '{0} est maintenant actif. Retrouvez-le dans Mes actifs, sous Pointage quotidien.', '', '', '{0} አሁን እየሰራ ነው። ከዕለታዊ ተመዝግቦ መግባት በታች ባለው «የእኔ ንብረቶች» ውስጥ ይመልከቱት።'],
  ['Enter a valid {0} mobile number.', '', '', 'Saisissez un numéro de mobile {0} valide.', '', '', 'ትክክለኛ የ{0} የሞባይል ቁጥር ያስገቡ።'],
  ['If the prompt does not come up, dial {0} on that phone to find and approve the pending payment yourself.', '', '', 'Si la demande n\'apparaît pas, composez {0} sur ce téléphone pour retrouver et valider vous-même le paiement en attente.', '', '', 'ጥያቄው ካልመጣ፣ በዚያ ስልክ ላይ {0} ይደውሉና በመጠባበቅ ላይ ያለውን ክፍያ እራስዎ ይፈልጉና ያጽድቁ።'],
  ['This recharge did not go through. This can happen if you did not approve the prompt in time, cancelled it, or had insufficient funds. Your {0} balance has not changed.', '', '', 'Cette recharge n\'a pas abouti. Cela peut arriver si vous n\'avez pas validé la demande à temps, si vous l\'avez annulée ou si votre solde était insuffisant. Votre solde {0} n\'a pas changé.', '', '', 'ይህ ሂሳብ መሙላት አልተሳካም። ጥያቄውን በጊዜ ካላጸደቁ፣ ከሰረዙት፣ ወይም በቂ ገንዘብ ከሌለዎት ይህ ሊከሰት ይችላል። የ{0} ቀሪ ሂሳብዎ አልተቀየረም።'],
  ['Enter at least {0}.', '', '', 'Saisissez au moins {0}.', '', '', 'ቢያንስ {0} ያስገቡ።'],
  ['This referral code belongs to another country. Ask for a {0} referral code.', '', '', 'Ce code de parrainage n\'est pas disponible. Demandez un code de parrainage de {0}.', '', '', ''],
  ['Automatic recharge is not available in {0} yet.', '', '', 'La recharge automatique n\'est pas encore disponible en {0}.', '', '', ''],
  ['Please enter your payment wallet number correctly, {0} digits', '', '', 'Veuillez saisir correctement votre numéro de portefeuille de paiement à {0} chiffres', '', '', ''],
  ['Choose {0}.', '', '', 'Choisissez {0}.', '', '', ''],
  ['The confirmed amount does not match the exact amount of this request ({0} USDT). Start a new request and send exactly the amount shown.', '', '', 'Le montant confirmé ne correspond pas au montant exact de cette demande ({0} USDT). Lancez une nouvelle demande et envoyez exactement le montant affiché.', '', '', ''],
  ['The confirmed on-chain amount ({0} USDT) is less than the {1} USDT claimed', '', '', 'Le montant confirmé sur la blockchain ({0} USDT) est inférieur aux {1} USDT déclarés', '', '', ''],
  ['Need {0}, have {1}', '', '', 'Il vous faut {0}, vous avez {1}', '', '', ''],
  ['Maximum withdraw is {0}', '', '', 'Le retrait maximum est de {0}', '', '', ''],
  ['Not enough balance, you have {0}', '', '', 'Solde insuffisant, vous avez {0}', '', '', ''],
  ['You already have a withdrawal of {0} waiting. Once it is paid you can request another.', '', '', 'Vous avez déjà un retrait de {0} en attente. Une fois payé, vous pourrez en demander un autre.', '', '', ''],
  ['You\'ve reached today\'s limit of {0} withdrawals. Try again tomorrow.', '', '', 'Vous avez atteint la limite du jour : {0} retraits. Réessayez demain.', '', '', ''],
  ['You\'ve reached today\'s limit of {0} withdrawal. Try again tomorrow.', '', '', 'Vous avez atteint la limite du jour : {0} retrait. Réessayez demain.', '', '', ''],
  ['{0} Credit', '', '', 'Crédit {0}', '', '', ''],
  ['{0} Adjustment', '', '', 'Ajustement {0}', '', '', ''],
  ['{0} — Clean Energy, Green Development', '', '', '{0} — Énergie propre, développement durable', '', '', ''],
  ['Coming soon in {0}', '', '', 'Bientôt disponible dans {0}', '', '', ''],
  ['Congratulations! You won {0}', '', '', 'Bravo ! Vous avez gagné {0}', '', '', ''],
  ['This amount is reserved for you for about {0} minutes.', '', '', 'Ce montant est réservé pour vous pendant environ {0} minutes.', '', '', ''],
  ['Payment received — {0} has been added to your wallet.', '', '', 'Paiement reçu — {0} ont été ajoutés à votre portefeuille.', '', '', ''],
  ['Payment received — your recharge has been added to your {0} wallet.', '', '', 'Paiement reçu — votre recharge a été ajoutée à votre portefeuille {0}.', '', '', ''],
  ['Returning to Home in {0}…', '', '', 'Retour à l\'accueil dans {0}…', '', '', ''],
  ['{0} is your {1} verification code. It expires in 10 minutes. Never share it with anyone.', '', '', '{0} est votre code de vérification {1}. Il expire dans 10 minutes. Ne le communiquez à personne.', '', '', ''],
// ---- CHOCO PATTERNS BEGIN (generated by build-i18n-choco.js)
  ["{0} cash bonus", '', '', "{0} en bonus", '', '', ''],
  ["{0} + 20 points", '', '', "=", '', '', ''],
  ["{0} + 100 points", '', '', "=", '', '', ''],
  ["Check in now · +{0}", '', '', "Pointer maintenant · +{0}", '', '', ''],
  ["{0} has been added to your wallet.", '', '', "{0} ont été ajoutés à votre portefeuille.", '', '', ''],
  ["You earned {0} from Milk Bar.", '', '', "Vous avez gagné {0} avec Tablette au lait.", '', '', ''],
  ["Day 12 · +{0}", '', '', "Jour 12 · +{0}", '', '', ''],
  ["Day 11 · +{0}", '', '', "Jour 11 · +{0}", '', '', ''],
  ["Day 10 · +{0}", '', '', "Jour 10 · +{0}", '', '', ''],
  ["100 P = {0}", '', '', "=", '', '', ''],
  ["Buy Now · {0}", '', '', "Acheter · {0}", '', '', ''],
  ["30 days · Daily {0}", '', '', "30 jours · Par jour {0}", '', '', ''],
  ["Cash voucher {0}", '', '', "Bon d'achat {0}", '', '', ''],
  ["The minimum deposit is {0}. Deposits are credited after you approve the mobile money prompt.", '', '', "Le dépôt minimum est de {0}. Les dépôts sont crédités après validation de la demande Mobile Money.", '', '', ''],
  ["Minimum {0} in multiples of {1}. A 15% service fee applies. Processed Monday to Saturday.", '', '', "Minimum {0} par multiples de {1}. Des frais de service de 15 % s'appliquent. Traités du lundi au samedi.", '', '', ''],
  ["You won {0}", '', '', "Vous avez gagné {0}", '', '', ''],
  ["In {0}", '', '', "Entrées {0}", '', '', ''],
  ["Total deposit {0}", '', '', "Total des dépôts {0}", '', '', ''],
  ["Deposit {0} more to reach VIP 2", '', '', "Déposez {0} de plus pour atteindre VIP 2", '', '', ''],
  ["Minimum {0} · multiples of {1}", '', '', "Minimum {0} · multiples de {1}", '', '', ''],
  ["Withdraw {0}", '', '', "Retirer {0}", '', '', ''],
  ["Username: {0}", '', '', "Nom d'utilisateur : {0}", '', '', ''],
  ["Joined: {0}", '', '', "Inscrit le {0}", '', '', ''],
  ["{0} Member", '', '', "{0} membre", '', '', ''],
  ["Bought {0}", '', '', "Achat de {0}", '', '', ''],
  ["{0} daily cashback", '', '', "Gain quotidien {0}", '', '', ''],
  ["{0} activated", '', '', "{0} activé", '', '', ''],
  ["{0} credit", '', '', "Crédit {0}", '', '', ''],
  ["Gift code redeemed: {0}", '', '', "Code cadeau utilisé : {0}", '', '', ''],
  ["Level {0} reward", '', '', "Récompense niveau {0}", '', '', ''],
  ["Minimum {0} P, in steps of {1} P · {2} P left to exchange today.", '', '', "Minimum {0} P, par multiples de {1} P · encore {2} P à échanger aujourd'hui.", '', '', ''],
  ["The minimum withdrawal is {0}. The transfer fee depends on the amount: see Fee rates on the Withdraw page.", '', '', "Le retrait minimum est de {0}. Les frais de transfert dépendent du montant : voir Tarifs des frais sur la page Retrait.", '', '', ''],
  ["The minimum withdrawal is {0} in multiples of {1}. The transfer fee depends on the amount: see Fee rates on the Withdraw page.", '', '', "Le retrait minimum est de {0}, par multiples de {1}. Les frais de transfert dépendent du montant : voir Tarifs des frais sur la page Retrait.", '', '', ''],
  ["The most you can withdraw at once is {0}", '', '', "Le maximum que vous pouvez retirer en une fois est de {0}", '', '', ''],
  ["Withdraw of {0} is processing. You will receive {1} after the {2} fee.", '', '', "Le retrait de {0} est en cours. Vous recevrez {1} après les frais de {2}.", '', '', ''],
  ["The minimum withdrawal is {0}. A {1}% service fee applies.", '', '', "Le retrait minimum est de {0}. Des frais de service de {1} % s'appliquent.", '', '', ''],
  ["Confirm {0} to", '', '', "Confirmez {0} vers", '', '', ''],
  ["Order #{0}", '', '', "Commande #{0}", '', '', ''],
  ["Day {0}/{1}", '', '', "Jour {0}/{1}", '', '', ''],
  ["#{0} · {1} days", '', '', "#{0} · {1} jours", '', '', ''],
  ["{0} days", '', '', "{0} jours", '', '', ''],
  ["{0} day", '', '', "{0} jour", '', '', ''],
  ["{0} days ago", '', '', "Il y a {0} jours", '', '', ''],
  ["{0} of {1} days", '', '', "{0} jours sur {1}", '', '', ''],
  ["{0} more day for the {1}-day bonus", '', '', "{0} jour de plus pour le bonus de {1} jours", '', '', ''],
  ["{0} more days for the {1}-day bonus", '', '', "{0} jours de plus pour le bonus de {1} jours", '', '', ''],
  ["Today, {0}", '', '', "Aujourd'hui, {0}", '', '', ''],
  ["Yesterday, {0}", '', '', "Hier, {0}", '', '', ''],
  ["Tomorrow, {0}", '', '', "Demain, {0}", '', '', ''],
  ["{0} slot on the wheel", '', '', "{0} case sur la roue", '', '', ''],
  ["{0} slots on the wheel", '', '', "{0} cases sur la roue", '', '', ''],
  ["{0} Points", '', '', "{0} points", '', '', ''],
  ["{0} points", '', '', "=", '', '', ''],
  ["{0} Point", '', '', "{0} point", '', '', ''],
  ["Buy a product of {0} or more: {1} token", '', '', "Achetez un produit de {0} ou plus : {1} jeton", '', '', ''],
  ["Buy a product of {0} or more: {1} tokens", '', '', "Achetez un produit de {0} ou plus : {1} jetons", '', '', ''],
  ["Every {0} friends who buy: {1} token", '', '', "Tous les {0} amis qui achètent : {1} jeton", '', '', ''],
  ["Every {0} friends who buy: {1} tokens", '', '', "Tous les {0} amis qui achètent : {1} jetons", '', '', ''],
  ["One cash-out at a time — once it is paid you can request the next. Up to {0} per day.", '', '', "Un retrait à la fois : une fois payé, vous pouvez demander le suivant. Jusqu’à {0} par jour.", '', '', ''],
  ["Minimum deposit {0}.", '', '', "Dépôt minimum {0}.", '', '', ''],
  ["The minimum deposit is {0}. Deposits are credited after the payment is confirmed.", '', '', "Le dépôt minimum est de {0}. Les dépôts sont crédités après la confirmation du paiement.", '', '', ''],
  ["The minimum withdrawal is {0} in multiples of {1}. A {2}% service fee applies.", '', '', "Le retrait minimum est de {0}, par multiples de {1}. Des frais de service de {2} % s'appliquent.", '', '', ''],
  ["Total invested {0}", '', '', "Total investi {0}", '', '', ''],
  ["Team size {0}", '', '', "Taille de l'équipe {0}", '', '', ''],
  ["Invest {0} more to reach VIP {1}", '', '', "Investissez encore {0} pour atteindre VIP {1}", '', '', ''],
  ["Add {0} more members to reach VIP {1}", '', '', "Ajoutez encore {0} membres pour atteindre VIP {1}", '', '', ''],
  ["Own an active product worth at least {0}", '', '', "Posséder un produit actif d'au moins {0}", '', '', ''],
  ["Have at least {0} team members who bought a product (you have {1})", '', '', "Avoir au moins {0} membres d'équipe ayant acheté un produit (vous en avez {1})", '', '', ''],
  ["Reach VIP level {0}", '', '', "Atteindre le niveau VIP {0}", '', '', ''],
  ["All · {0} P", '', '', "Tout · {0} P", '', '', ''],
  ["Minimum {0} P, in steps of {1} P.", '', '', "Minimum {0} P, par multiples de {1} P.", '', '', ''],
  ["Enter points in steps of {0} P", '', '', "Saisissez des points par multiples de {0} P", '', '', ''],
  ["{0} points will be used.", '', '', "{0} points seront utilisés.", '', '', ''],
  ["Redeem {0}?", '', '', "Échanger {0} ?", '', '', ''],
  ["Daily draw at {0}", '', '', "Tirage à {0}", '', '', ''],
  ["Our team replies during {0}.", '', '', "Notre équipe répond de {0}.", '', '', ''],
  ["Exchanged {0} P for {1}", '', '', "{0} P échangés contre {1}", '', '', ''],
  ["Checked in! +{0}", '', '', "Pointage fait ! +{0}", '', '', ''],
  ["Salary claimed! +{0}", '', '', "Salaire reçu ! +{0}", '', '', ''],
  ["Minimum amount is {0}", '', '', "Le montant minimum est de {0}", '', '', ''],
  ["Minimum withdrawal is {0}", '', '', "Le retrait minimum est de {0}", '', '', ''],
  ["Minimum deposit is {0}", '', '', "Le dépôt minimum est de {0}", '', '', ''],
  ["The draw opens at {0}", '', '', "Le tirage ouvre à {0}", '', '', ''],
  ["Team of {0}", '', '', "Équipe de {0}", '', '', ''],
  ["Joined {0}", '', '', "Inscrit le {0}", '', '', ''],
  ["Active ({0})", '', '', "En cours ({0})", '', '', ''],
  ["Finished ({0})", '', '', "Terminées ({0})", '', '', ''],
  ["Service fee ({0}%)", '', '', "Frais de service ({0} %)", '', '', ''],
  ["After {0} minutes", '', '', "Après {0} minutes", '', '', ''],
  ["ID: {0}", '', '', "ID : {0}", '', '', ''],
  ["{0} lucky users will win daily!", '', '', "{0} chanceux gagnent chaque jour !", '', '', ''],
  ["Next: VIP {0}", '', '', "Suivant : VIP {0}", '', '', ''],
  ["Up to {0}% commission on level 1.", '', '', "Jusqu'à {0} % de commission au niveau 1.", '', '', ''],
// ---- CHOCO PATTERNS END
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
  ? I18N_MAX_LEN_OVERRIDE : 400;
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
  if (hit === key) { _i18nBlock.delete(el); el.removeAttribute('data-i18n-b'); return false; }
  i18nSetBlockHtml(el, hit);
  _i18nBlock.set(el, { src: srcHtml, written: el.innerHTML });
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
// Choco-specific loader treatment -- the replacement loader shows a plain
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
  // Choco has no language switcher: the country decides (Uganda English, Côte d'Ivoire French), so no stored choice is read.
  const allowed = LANG_ALLOWED.length ? LANG_ALLOWED : ['en'];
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
function fmtUGX(n){
  const v = Number(n)||0;
  const hasCents = Math.round(v*100)%100 !== 0;
  return cur() + ' ' + v.toLocaleString('en-UG', hasCents ? {minimumFractionDigits:2,maximumFractionDigits:2} : {});
}



// subagent-audit-caught: the deposit/withdraw amount fields have no
// oninput sanitizer, and every amount the app itself shows (quick-amount
// chips, "min UGX 30,000" hints) is comma-formatted via fmtUGX() -- so a
// member typing "30,000" out of habit fed straight into a bare parseInt()
// stops at the comma (parseInt("30,000",10) === 30), producing a
// nonsensical "Minimum amount is UGX 30,000" rejection right next to an
// input that visibly still reads "30,000". Strips thousands separators
// before parsing.
function parseMoneyInput(v){ return parseInt(String(v||'').replace(/,/g,''), 10); }
function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
// Owner: "on announcement welcome dialog, make when l can put a link text
// just within the message body so as l put the WhatsApp group link in
// the text, so it will be link text." Auto-detects any http(s) URL
// (exactly the form WhatsApp itself gives you when you copy a group
// invite link) typed directly inside a plain-text message and turns just
// that substring into a real clickable link -- everything else stays
// plain text. esc() runs FIRST over the whole string, so this is safe to
// render as innerHTML: the only markup that can ever appear is the <a>
// tag this function itself adds, never anything from the admin-entered
// text (an already-escaped '&amp;' inside a matched URL is correctly
// re-decoded by the browser when it appears inside the href attribute).
const URL_PATTERN = /(https?:\/\/[^\s<]+)/g;
function linkifyText(text){
  return esc(text).replace(URL_PATTERN, url => `<a href="${url}" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline;font-weight:700;">${url}</a>`);
}











// ── THE APP'S NAME ──
// Owner: "l would like to also to edit the app name choco, so make it when it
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
// make choco to be default name" -- a hardcoded default is exactly what made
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
// Was `|| 'Choco'` -- a real bug, not a design choice: with no
// admin-set brandName yet (a fresh Choco deploy, before the owner has
// opened Admin -> Settings), every sentence-form use of the brand name
// literally rendered the word "Choco". Choco is this app's own real name,
// not an inherited-fork placeholder, so it is the correct fallback here --
// unlike the wordmark below, which stays blank on purpose.
function brandName(){
  return brandNameKnown() || 'Choco';
}
var BRAND_CACHE_KEY = 'choco_brand_name';
// The wordmark: just the name, in caps. Used to split off the LAST letter
// into an accent colour ("CHIP+Z") -- a pun specific to Choco's own name
// that means nothing for any other brand, dropped per the owner's "don't
// use anything that was Choco" instruction rather than carried over as a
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
// along with the rest of its Choco-derived design) and the browser/tab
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
  try { document.title = known; } catch (_) {}
  // Remember it for the next launch. This is the whole fix for "on start up
  // loader it was still saying choco": the loading screen paints long before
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


// Owner: the box sits right after the "+251" chip, so the number is shown the way it is dialled from abroad,
// +251 986433477: NO leading 0 (a number typed or auto-filled as 0986433477, or as +251986433477 or
// 251986433477, is shown as 986433477). cleanPhone()/localDigits() still accept every form, so nothing that
// was saved with a 0 stops working.
// The Log In box takes a phone number OR a username. The first letter typed makes it a username: the country button gives way to a person icon.
const isLoginName = v => /[a-z]/i.test(String(v || ''));
function sanitizeUsernameInput(el){ const v = el.value.toLowerCase().replace(/[^a-z0-9]/g, ''); if (el.value !== v) el.value = v; }
function paintLoginKind(){
  const el = document.getElementById('loginPhone'), d = document.getElementById('loginDial'), u = document.getElementById('loginUserIc'); if (!el || !d || !u) return;
  const name = isLoginName(el.value); d.style.display = name ? 'none' : ''; u.style.display = name ? '' : 'none';
}
window._chocoLoginRegion = function(key){ if (REGION.key !== key) setRegion(key, { force: true }); };
function sanitizePhoneInput(el){
  if (el && el.id === 'loginPhone') { if (isLoginName(el.value)) { sanitizeUsernameInput(el); return paintLoginKind(); } paintLoginKind(); }
  if (el && (el.id === 'loginPhone' || el.id === 'regPhone')) { const k = detectRegionFromTyped(el.value); if (k && k !== REGION.key) setRegion(k); }
  let digits = el.value.replace(/\D/g, '');
  const len = localLen(), d = dial();
  if (digits.startsWith(d) && digits.length > len) digits = digits.slice(d.length);
  if (keepsLeadZero()) digits = digits.replace(/^00+/, '0'); else digits = digits.replace(/^0+/, '');
  if (digits.length > len) digits = digits.slice(0, len);
  if (el.value !== digits) el.value = digits;
}
// A password manager can fill the box with 0986433477 without any typing event, so the sign-in boxes are
// re-checked shortly after the screen opens and again whenever it comes back to the front.
function tidyAuthPhones(){ for (const id of ['loginPhone', 'regPhone']) { const el = document.getElementById(id); if (el && el.value) sanitizePhoneInput(el); } }
[300, 1000, 2500].forEach(ms => setTimeout(tidyAuthPhones, ms));
window.addEventListener('pageshow', tidyAuthPhones);
document.addEventListener('visibilitychange', () => { if (!document.hidden) tidyAuthPhones(); });
function $(id){ return document.getElementById(id); }
function togglePw(id, btn){
  const el = $(id);
  const showing = el.type === 'password';
  el.type = showing ? 'text' : 'password';
  if (btn) {
    btn.innerHTML = uiIc(showing ? 'eye-off' : 'eye');
    btn.setAttribute('aria-label', showing ? 'Hide password' : 'Show password');
  }
}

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
try { window._suppressAutofillLogin = sessionStorage.getItem('choco_relogin_required') === '1'; } catch (_) {}
var _memberSession = window.createChocoIdleSession('choco_member_session', function(){
  window._triedAutoSignIn = true;
  document.querySelectorAll('.sheet-bg.show,.modal-bg.show,.pay-page.show,#msgDetailBg.show').forEach(el => el.classList.remove('show'));
  document.documentElement.style.overflow = ""; document.body.style.overflow = "";
  $('loadingScreen').style.display = 'none';
  $('app').style.display = 'none';
  $('authScreen').style.display = '';
  // {auto:true} -- see doLogout()'s own comment on why an idle timeout must
  // NOT permanently disable Chrome's autofill-then-submit convenience the
  // way a deliberate "Log Out" tap does.
  window.doLogout({ auto: true }).catch(() => {});
  notify(window._sessionFailureMessage || 'Your session ended. Please log in again. If this repeats, check automatic date and time on your phone.');
  window._sessionFailureMessage = '';
}, () => post('/auth/session/activity', {}));
var _apiPending = new Map();
function api(path, opts){
  opts = opts || {};
  // Share only concurrent reads. Payments and all other writes always run once
  // per explicit call, and reads are never cached across account changes.
  if (opts.body || opts.signal || (opts.method && opts.method !== 'GET')) return apiRequest(path, opts);
  const key = STATE.authEpoch + ':' + REGION.key + ':' + path;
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
  const timeout = setTimeout(abort, 45000);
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
    // Public pages and the sign-in calls are asked for in the country on screen (a signed-in member's own country is read from the
    // database by the server, whatever is sent here). A query parameter keeps GET requests free of a CORS preflight.
    let url = API_BASE + path;
    if ((isPublicCall || (path.indexOf('/auth/') === 0 && path.indexOf('/auth/session/') !== 0)) && !/[?&]region=/.test(path)) url += (path.indexOf('?') >= 0 ? '&' : '?') + 'region=' + encodeURIComponent(REGION.key);
    const resp = await fetch(url, Object.assign({}, opts, { headers, signal: controller.signal }));
    data = await resp.json();
    if (resp.status === 401 && !isPublicCall && STATE.authEpoch === startEpoch && STATE.user) {
      window._sessionFailureMessage = 'Your login session was rejected. Please log in again. If this continues, contact support.';
      _memberSession.expire();
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid response');
  } catch (e) {
    if (!isPublicCall && STATE.authEpoch !== startEpoch) return { status: 'error', stale: true, message: 'Session changed' };
    return { status: 'error', code: 'NETWORK', message: controller.signal.aborted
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
  return data;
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
  // a session restore landing a moment later runs enterApp(), which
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
// Shown when the app opens but the server cannot be reached. The sign-in is
// kept; "Try again" reloads once the connection is back.
function showRetryScreen(msg){
  try { const ls = $('loadingScreen'); if (ls) ls.style.display = 'none'; } catch(_){}
  if ($('retryScreen')) return;
  const box = document.createElement('div');
  box.id = 'retryScreen';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:99998;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--snow-canvas,#fff7e6);');
  box.innerHTML = '<div style="max-width:320px;text-align:center"><div style="font-size:20px;font-weight:800;margin-bottom:10px">' + esc(brandName()) + '</div><div style="font-size:15px;line-height:1.5;margin-bottom:18px">' + esc(msg || 'Could not reach the server. Check your connection and try again.') + '</div><button type="button" class="btn btn-red btn-lg btn-block" id="retryBtn">Try again</button></div>';
  document.body.appendChild(box);
  $('retryBtn').onclick = function(){ location.reload(); };
  try { applyLanguage && applyLanguage(); } catch(_){}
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
  const pf = regionPrefixes(), keepsZero = pf.length > 0 && pf.every(x => String(x).startsWith('0'));
  if (!keepsZero && s.startsWith('0') && s.length === len + 1) return s.slice(1);
  if (s.length === len) return s;
  return null;
}
// The login address this account signs in with (only the digits before the @ are sent to the server). It MUST
// produce exactly the same string as phoneToEmail() in server.js, or a
// member would create one account and then log in looking for another.
// Uganda keeps the bare local digits it has always used, so no existing
// login changes; every other region carries its dialling code, because the
// same local number exists in more than one country and the bare digits
// alone would put a Kenyan inside a Ugandan's account.
// The login address for a number, in THIS region's shape. Must match
// server.js's phoneToEmail() exactly, character for character -- they are
// two implementations of one string, and a disagreement means a member
// creates one account and then signs in looking for another.
//
// `usesBareLocal` comes from the server (publicRegionView) because the
// answer depends on the FOUNDING region's dialling code, which the app
// cannot see. The `!== false` default keeps the bare form when talking to a
// server that is a deploy behind and does not send the flag -- that is the
// shape every account created before regions existed already has.
function phoneToEmail(phone){
  return loginAddressFor(phone, REGION.usesBareLocal !== false);
}
function loginAddressFor(phone, bare){
  const pf = regionPrefixes(), keepsZero = pf.length > 0 && pf.every(x => String(x).startsWith('0'));
  const local = localDigits(phone) || (keepsZero ? String(phone).replace(/\D/g,'') : String(phone).replace(/\D/g,'').replace(/^0+/, ''));
  return (bare ? local : dial() + local) + '@choco-platform.com';
}
// Every address this number could have been registered under, most likely
// first. A sign-in answers "no such account" with the same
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
  // Only THIS country's address: Uganda signs in as 256xxxxxxxxx, Côte d'Ivoire as its bare 10 digits. Never the other country's.
  const list = [phoneToEmail(phone)];
  return list.filter((e, i) => list.indexOf(e) === i);
}
function cleanPhone(raw){
  const local = localDigits(raw);
  if (!local) return null;
  const pfx = regionPrefixes();
  if (pfx.length && !pfx.some(p => local.startsWith(p))) return null;
  return dialPlus() + local;
}


function showAuthTab(tab){
  if (tab === 'forgot') { try { paintForgotSupport(); forgotStep(1); } catch (_) {} }
  $('loginPane').style.display = tab === 'login' ? '' : 'none';
  $('registerPane').style.display = tab === 'register' ? '' : 'none';
  $('forgotPane').style.display = tab === 'forgot' ? '' : 'none';
  // Clears any OTP already sent/verified for whichever pane is being switched INTO, so a stale ticket is never reused.
  if (tab === 'register') window._regOtp = { otpId: null, ticket: null, phone: '' };
  if (tab === 'forgot') window._forgotOtp = { otpId: null, ticket: null, phone: '' };
  stopSmsCodeListener();
  try { window.scrollTo(0, 0); } catch (_) {}
}
// The reset page has two steps (phone, then code + new password), shown with the design's step dots.
function forgotStep(n){
  $('forgotStep1').style.display = n === 1 ? '' : 'none';
  $('forgotStep2').style.display = n === 2 ? '' : 'none';
  $('forgotDot1').classList.toggle('on', n === 1); $('forgotDot2').classList.toggle('on', n === 2);
  $('forgotTitle').textContent = n === 1 ? 'Reset password' : 'Enter the code';
  $('forgotSub').textContent = n === 1 ? 'We will text you a 6-digit code' : 'Sent to ' + dialPlus() + ' ' + maskedTail($('forgotPhone').value);
}
window.toggleRegTerms = function(){ const b = $('regTermsBox'); const off = !b.classList.contains('off'); b.classList.toggle('off', off); b.setAttribute('aria-checked', String(!off)); };
// Owner: "there is a bug which shows 2 pages after registration, ie registration page combines with other
// pages". Once a member is inside the app, the sign-in screen must be put back to a clean Log In page:
// before this the Sign Up pane (with the phone, the password and the referral code still typed in) stayed
// the pane that was "on", so it was the page that came back, with those typed values, the next time the
// sign-in screen showed (after Log Out, an expired session, or a Back press).
function resetAuthScreen(){
  try {
    showAuthTab('login');
    for (const id of ['regUsername', 'regPhone', 'regOtp', 'regPassword', 'regPassword2', 'regReferral',
                      'forgotPhone', 'forgotOtp', 'forgotPassword', 'forgotPassword2', 'loginPassword']) {
      const el = $(id); if (el) el.value = '';
    }
    window._regOtp = { otpId: null, ticket: null, phone: '' };
    window._forgotOtp = { otpId: null, ticket: null, phone: '' };
    setBtnLoading('regBtn', false, 'Create account');
    setBtnLoading('loginBtn', false, 'Log in');
  } catch (_) {}
}
// ── OTP RESEND COOLDOWN ──
// Shared by every OTP step (registration, forgot-password, add-wallet) so
// "Resend code" cannot be mashed into a second/third paid SMS the instant
// the first one goes out. Purely a client-side courtesy -- the real limit is
// the server's per-day cap (see otpDailyLimit() in server.js); this just
// keeps an impatient double-tap from wasting one of that limited daily count
// on nothing.
var _otpCooldownActive = {};
function startOtpResendCooldown(linkId, seconds, idleLabel){
  const el = $(linkId);
  if (!el) return;
  const label = idleLabel || 'Send Code';
  _otpCooldownActive[linkId] = true;
  el.style.pointerEvents = 'none';
  el.style.opacity = '.55';
  let remaining = seconds;
  const tick = () => {
    if (!el.isConnected) { delete _otpCooldownActive[linkId]; return; } // sheet/pane torn down mid-countdown
    if (remaining <= 0) {
      _otpCooldownActive[linkId] = false;
      el.textContent = label;
      el.style.pointerEvents = '';
      el.style.opacity = '';
      return;
    }
    el.textContent = `${label} (${remaining}s)`;
    remaining--;
    setTimeout(tick, 1000);
  };
  tick();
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
function setBtnLoading(id, loading, label, busy){
  const btn = $(id);
  btn.disabled = loading;
  btn.textContent = loading ? (busy || '') : label;
}
function fbErrMsg(e){
  const code = e && e.code || '';
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') return 'Incorrect username, phone number or password.';
  if (code === 'auth/user-not-found') return 'No account found for that number.';
  if (code === 'auth/email-already-in-use') return 'An account with that number already exists.';
  if (code === 'auth/weak-password') return 'Password must be at least 6 characters.';
  if (code === 'auth/too-many-requests') return 'Too many attempts. Try again shortly.';
  // A weak connection is the commonest real failure here, and without these
  // the member was shown developer text, e.g.
  // "Error (auth/network-request-failed)."
  if (code === 'auth/network-request-failed' || code === 'auth/timeout') return 'Could not reach the sign-in service. Check your connection and try again.';
  if (code === 'auth/user-disabled') return 'This account has been disabled. Contact support.';
  if (code === 'auth/invalid-email') return 'Enter a valid mobile number.';
  if (code === 'auth/operation-not-allowed' || code === 'auth/internal-error' || code === 'auth/quota-exceeded' || code === 'auth/app-not-authorized' || code === 'auth/invalid-api-key')
    return 'Sign-in is temporarily unavailable. Please try again shortly.';
  const msg = e && e.message;
  // Any other auth code, or developer wording, is not for members.
  if (code.indexOf('auth/') === 0 || /\(auth\/[a-z-]+\)/i.test(msg || '')) return 'Something went wrong. Try again.';
  return msg ? msg : 'Something went wrong. Try again.';
}
// ── THE SIGN-IN SCRIPT MAY NOT HAVE RUN ──
// Sign-in is a small <script type="module"> in index.html that defines window.fbSignIn / fbCreateUser / fbAuth and announces who is signed in
// ('snow-auth'). If it never runs (a very old browser that does not support modules, storage disabled), none of them are defined and the
// loading screen would stay up for ever. Two guards:
//   - authReady(): login/sign-up wait briefly for it, then say so instead of throwing "window.fbSignIn is not a function" at a member;
//   - a watchdog that, if it has still not appeared, hides the spinner, shows the login screen and says what is wrong. Non-destructive: if
//     the script arrives late, its own snow-auth event carries on as normal.
function authReady(maxMs, needs){
  maxMs = Number(window._AUTH_READY_MS) || maxMs;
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
    $('loadingScreen').style.display = 'none';
    if ($('app').style.display === 'none') $('authScreen').style.display = '';
    notify('Could not load the sign-in service. Check your connection, then reload the app.');
  } catch (_) {}
}, Number(window._AUTH_WATCHDOG_MS) || 15000);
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
// login address. Owner: "Why is Google saving authentication data like
// this, l only wanted it to be without @". An earlier attempt set only the
// cosmetic `name` field and kept the email as `id`, but Android's Google
// Password Manager lists the `id` and ignores `name`, so the
// "<digits>@choco-platform.com" kept showing. The login address is a
// pure function of the phone number, so nothing is lost by not storing it:
// tryAutoSignIn() rebuilds it with loginAddressCandidates().
async function storeCredentialIfPossible(email, pass, displayPhone){
  if (!credManSupported()) return;
  const local = isLoginName(displayPhone) ? displayPhone : displayPhone ? localDigits(displayPhone) : null;
  const id = local || email;
  try { await navigator.credentials.store(new PasswordCredential({ id, password: pass, name: id })); } catch (_) {}
}

window.doLogin = async function(){
  if (window._loginInProgress) return;
  window._loginInProgress = true;
  try {
  if (window._logoutPromise) await window._logoutPromise;
  const typed = $('loginPhone').value.trim(), asName = isLoginName(typed);
  if (!typed) return notify('Enter your username or phone number.');
  const phone = asName ? typed.toLowerCase() : cleanPhone(typed);
  const pass = $('loginPassword').value;
  if (!phone) return notify('Enter a valid ' + regionName() + ' mobile number.');
  if (!pass) return notify('Enter your password.');
  setBtnLoading('loginBtn', true, 'Log in', 'Logging in…');
  window._pendingLoginSuccess = true;
  try {
    // Tries this region's address, then the other shape for the same region
    // -- see loginAddressCandidates(). The LAST error is the one reported, so
    // a genuinely wrong password still reads as a wrong password.
    if (!(await authReady(8000, 'fbSignIn'))) throw new Error('Sign-in is not available right now. Check your connection and try again.');
    const tries = asName ? [phone] : loginAddressCandidates(phone);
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
  }
  catch (e) {
    window._pendingLoginSuccess = false;
    notify(fbErrMsg(e));
    setBtnLoading('loginBtn', false, 'Log in');
  }
  } finally {
    window._loginInProgress = false;
    if (!window._suppressAutofillLogin) window._autofillLoginTried = false;
    setBtnLoading('loginBtn', false, 'Log in');
  }
};
// ── SIGN UP: phone -> OTP -> password -> confirm password ──
// Rebuilt to the owner's exact mockup: ONE screen -- phone, verification
// code (with an inline Send Code button), password, confirm password,
// invitation code -- not the earlier 3-step wizard. Send Code just fills
// otpId; the actual OTP verify happens inside doRegister() itself, right
// before the account is created, so the whole flow is still exactly two
// taps (Send Code, then Register) with no separate "step" screens to
// navigate through.
window._regOtp = { otpId: null, ticket: null, phone: '' };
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
function listenForSmsCode(inputId){
  try {
    stopSmsCodeListener();
    if (!('OTPCredential' in window) || !navigator.credentials || typeof AbortController === 'undefined') return;
    const ac = _webOtpAbort = new AbortController();
    navigator.credentials.get({ otp: { transport: ['sms'] }, signal: ac.signal }).then(cred => {
      const el = $(inputId);
      if (!cred || !cred.code || ac.signal.aborted || !el) return;
      el.value = String(cred.code).replace(/\D/g, '').slice(0, 6);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }).catch(() => {});
  } catch (_) {}
}
// The ticket from a successful verify stays valid for 15 minutes but the
// code it came from expires after 10, so a ticket older than this is checked
// again rather than trusted -- the server then says plainly if the code ran out.
var OTP_TICKET_FRESH_MS = 9 * 60 * 1000;
// Verifies the code the member typed, once. Called the instant the sixth
// digit lands (onRegOtpInput) and again from doRegister(); whichever asks
// second reuses the first one's result (or its still-running request)
// instead of spending another of the code's five attempts.
function regVerifyOtp(code){
  const st = window._regOtp;
  if (!st.otpId) return Promise.resolve({ ok: false, message: 'Please tap Send Code first.' });
  if (st.ticket && st.verifiedCode === code && Date.now() - st.verifiedAt < OTP_TICKET_FRESH_MS) return Promise.resolve({ ok: true });
  if (st.pending && st.pendingCode === code) return st.pending;
  st.pendingCode = code;
  const p = post('/auth/otp/verify', { otpId: st.otpId, code }).then(v => {
    // A resend (or leaving the pane) replaced this state while the request
    // was in flight -- its answer belongs to a code that is no longer current.
    if (window._regOtp !== st) return { ok: false, stale: true };
    st.pending = null;
    if (v.status === 'success') {
      st.ticket = v.ticket; st.verifiedCode = code; st.verifiedAt = Date.now();
      return { ok: true };
    }
    return { ok: false, message: v.message || 'Incorrect verification code.' };
  });
  st.pending = p;
  return p;
}
window.onRegOtpInput = function(el){
  if (/\D/.test(el.value)) el.value = el.value.replace(/\D/g, '');
  const code = el.value;
  const st = window._regOtp;
  if (code.length !== 6 || !otpVerificationEnabled() || !st.otpId) return;
  if (st.phone !== cleanPhone($('regPhone').value)) return;
  regVerifyOtp(code).then(r => { if (!r.ok && !r.stale) notify(r.message); });
};
window.doRegSendOtp = async function(){
  const phone = cleanPhone($('regPhone').value);
  if (!phone) return regError('Enter a valid ' + regionName() + ' mobile number.');
  regError('');
  setBtnLoading('regSendOtpBtn', true, 'Send Code', 'Sending…');
  const d = await post('/auth/otp/send', { purpose: 'register', phone });
  setBtnLoading('regSendOtpBtn', false, 'Send Code');
  if (d.status !== 'success') return regError(d.message || 'Could not send the code');
  window._regOtp = { otpId: d.otpId, ticket: null, phone };
  const otpInput = $('regOtp');
  if (otpInput) { otpInput.value = ''; try { otpInput.focus(); } catch (_) {} }
  notify('Verification code sent. It can take a moment to arrive.');
  startOtpResendCooldown('regSendOtpBtn', 30);
  listenForSmsCode('regOtp');
};
window.doRegister = async function(){
  const username = $('regUsername').value.trim().toLowerCase();
  if (!/^[a-z][a-z0-9]{3,14}$/.test(username)) return regError('Use 4 to 15 letters and numbers for the username, starting with a letter.');
  const phone = cleanPhone($('regPhone').value);
  const code = ($('regOtp').value || '').trim();
  const pass = $('regPassword').value;
  const pass2 = $('regPassword2').value;
  // Referral code box is prefilled from ?ref= (see captureReferralFromUrl)
  // but stays editable -- whatever's in the box at submit time wins,
  // whether that's the link's code, untouched, or something typed by hand.
  // Choco makes it REQUIRED (Snow allowed skipping it) -- see CLAUDE.md.
  const referral = $('regReferral').value.trim();
  if (!phone) return regError('Enter a valid ' + regionName() + ' mobile number.');
  const termsBox = $('regTermsBox');
  if (termsBox && termsBox.classList.contains('off')) return regError('Please confirm you are 18 or older and accept the Terms to continue.');
  const otpOn = otpVerificationEnabled();
  if (otpOn) {
    if (!window._regOtp.otpId || window._regOtp.phone !== phone)
      return regError('Please tap Send Code first.');
    if (!/^\d{6}$/.test(code)) return regError('Enter the 6-digit verification code sent to your phone.');
  }
  if (!pass || pass.length < 6) return regError('Password must be at least 6 characters.');
  if (pass !== pass2) return regError('The two passwords do not match.');
  // Required or not is the SERVER's call (settings.referralRequired), which
  // already accounts for the founder case: on a platform with no members yet
  // there is no code in existence to type, so the first account is let
  // through. Hard-coding "always required" here made the app impossible to
  // sign up to at all on day one.
  if (!referral && referralIsRequired())
    return regError('A referral code is required to sign up. Ask the person who invited you for theirs.');
  regError('');
  // See authReady(): without the sign-in service there is nothing to
  // create the account with, and the code below would only throw at the member.
  if (!(window.fbCreateUser && window.fbAuth)) {
    setBtnLoading('regBtn', true, 'Create account', 'Connecting…');
    const ready = await authReady(8000, 'fbCreateUser');
    setBtnLoading('regBtn', false, 'Create account');
    if (!ready) return regError('Sign-up is not available right now. Check your connection and try again.');
  }
  // Owner: "when l disable otp verification system the functions go away
  // completely" -- with the toggle off, registration skips straight to
  // account creation, no /auth/otp/verify call and no ticket. The server's
  // own /register mirrors this (see completeRegistrationCore()'s caller):
  // it only demands otpTicket when settings.otpVerificationEnabled is true.
  if (otpOn) {
    // Usually already done: the code is verified as soon as its sixth digit
    // is entered (onRegOtpInput), so this resolves instantly and the button
    // goes straight to "Creating your account…". Only a code that has not
    // been checked yet shows the extra "Verifying code…" step.
    const st = window._regOtp;
    const checked = st.ticket && st.verifiedCode === code && Date.now() - st.verifiedAt < OTP_TICKET_FRESH_MS;
    if (!checked) setBtnLoading('regBtn', true, 'Create account', 'Verifying code…');
    const r = await regVerifyOtp(code);
    if (!r.ok) {
      setBtnLoading('regBtn', false, 'Create account');
      return regError(r.stale ? 'A new code was sent. Enter the latest code.' : (r.message || 'Incorrect verification code.'));
    }
  }
  setBtnLoading('regBtn', true, 'Create account', 'Creating your account…');
  STATE.refCode = referral; STATE.regUsername = username;
  window._pendingRegPin = '';
  window._pendingRegPhone = phone;
  window._pendingRegOtpTicket = window._regOtp.ticket;
  try {
    const email = phoneToEmail(phone);
    await window.fbCreateUser(email, pass, { otpTicket: window._regOtp.ticket || '', username });
    storeCredentialIfPossible(email, pass, phone);
  }
  catch (e) {
    // Owner-reported real bug: a login can exist with no
    // matching Choco profile -- e.g. an earlier registration attempt whose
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
    // erroring). window._pendingRegPin/_pendingRegPhone are already set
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
        if (sameUid && STATE.user && STATE.user.uid === sameUid)
          await bootFromNetwork(sameUid);
        return;
      } catch (_) { /* wrong password -- fall through to the real error */ }
    }
    // No account came out of this attempt, so what was staged for
    // finishing it means nothing. Left set, the next thing to sign in on this
    // tab -- possibly a different member logging in -- would be treated by
    // bootFromNetwork() as a registration that just happened: a needless
    // /register call, and a "Registration successful" toast on a plain login.
    window._pendingRegPin = ''; window._pendingRegPhone = ''; window._pendingRegOtpTicket = '';
    regError(fbErrMsg(e));
    setBtnLoading('regBtn', false, 'Create account');
  }
};
// ── FORGOT PASSWORD: phone -> OTP -> new password, one screen ──
// Reached from the Log In screen. No session exists yet (the
// member cannot sign in, that's the whole point) -- identity is proven by
// the OTP ticket alone, and the password itself is changed server-side via
// /auth/reset/confirm (Admin SDK, no active session needed). Same
// single-screen pattern as the rebuilt Sign Up above (Send Code fills
// otpId, the real verify happens inside the submit handler), not the
// earlier 3-step wizard.
window._forgotOtp = { otpId: null, ticket: null, phone: '' };
function forgotError(msg){ if (msg) notify(msg); }
// Owner: "remove OTPs" -- a forgotten password is now reset by Support (the admin panel can set a new one),
// so the Forgot Password screen only shows how to reach Support.
function paintForgotSupport(){
  const box = $('forgotSupportLinks'); if (!box) return;
  const st = STATE.settings || {};
  const link = (href, label, icon) => `<a class="btn btn-line btn-lg btn-block" href="${esc(href)}" target="_blank" rel="noopener">${uiIc(icon)}${esc(label)}</a>`;
  const out = [];
  const wa = st.whatsappContact || st.whatsappGroup; if (wa) out.push(link(wa, 'WhatsApp Support', 'message'));
  if (st.supportTelegram) out.push(link(st.supportTelegram, 'Telegram Customer Service', 'headset'));
  if (st.telegramGroup) out.push(link(st.telegramGroup, 'Telegram Group', 'users'));
  box.innerHTML = out.length ? '<div class="divider-or">Need help?</div>' + out.join('') : '';
  applyLanguage();
}
window.doForgotSendOtp = async function(){
  const phone = cleanPhone($('forgotPhone').value);
  if (!phone) return forgotError('Enter a valid ' + regionName() + ' mobile number.');
  forgotError('');
  setBtnLoading('forgotSendOtpBtn', true, 'Send code', 'Sending…');
  const d = await post('/auth/otp/send', { purpose: 'reset', phone });
  setBtnLoading('forgotSendOtpBtn', false, 'Send code');
  if (d.status !== 'success') return forgotError(d.message || 'Could not send the code');
  window._forgotOtp = { otpId: d.otpId, ticket: null, phone };
  const otpInput = $('forgotOtp');
  if (otpInput) { otpInput.value = ''; try { otpInput.focus(); } catch (_) {} }
  notify('Verification code sent. It can take a moment to arrive.');
  forgotStep(2);
  startOtpResendCooldown('forgotResend', 30, 'Resend code');
  listenForSmsCode('forgotOtp');
};
window.doForgotSubmit = async function(){
  const phone = cleanPhone($('forgotPhone').value);
  const code = ($('forgotOtp').value || '').trim();
  const pass = $('forgotPassword').value;
  const pass2 = $('forgotPassword2').value;
  if (!phone) return forgotError('Enter a valid ' + regionName() + ' mobile number.');
  if (!window._forgotOtp.otpId || window._forgotOtp.phone !== phone) return forgotError('Please tap Send Code first.');
  if (!/^\d{6}$/.test(code)) return forgotError('Enter the 6-digit verification code sent to your phone.');
  if (!pass || pass.length < 6) return forgotError('Password must be at least 6 characters.');
  if (pass !== pass2) return forgotError('The two passwords do not match.');
  forgotError('');
  setBtnLoading('forgotSubmitBtn', true, 'Reset password', 'Verifying code…');
  const v = await post('/auth/otp/verify', { otpId: window._forgotOtp.otpId, code });
  if (v.status !== 'success') { setBtnLoading('forgotSubmitBtn', false, 'Reset password'); return forgotError(v.message || 'Incorrect verification code.'); }
  window._forgotOtp.ticket = v.ticket;
  setBtnLoading('forgotSubmitBtn', true, 'Reset password', 'Resetting password…');
  const d = await post('/auth/reset/confirm', { phone: window._forgotOtp.phone, ticket: window._forgotOtp.ticket, newPassword: pass });
  setBtnLoading('forgotSubmitBtn', false, 'Reset password');
  if (d.status !== 'success') return forgotError(d.message || 'Could not reset your password');
  notify('Password reset. Please log in.');
  window._forgotOtp = { otpId: null, ticket: null, phone: '' };
  $('loginPhone').value = $('forgotPhone').value; paintLoginKind();
  $('loginPassword').value = '';
  forgotStep(1);
  showAuthTab('login');
};
window.doLogout = function(opts){
  if (window._logoutPromise) return window._logoutPromise;
  window._logoutPromise = performMemberLogout(opts).finally(() => { window._logoutPromise = null; });
  return window._logoutPromise;
};
async function performMemberLogout(opts){
  // {auto:true} marks an AUTOMATIC sign-out (the idle-session timeout
  // above) rather than the member tapping Log Out themselves. Owner: "auto
  // login when Google details are put, it fails to login automatically, so
  // l have to press button, why" -- traced to this function: every logout,
  // idle-triggered or not, was permanently setting the SAME
  // choco_relogin_required flag that blocks Chrome's autofill-then-submit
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
  const phoneInput = $('loginPhone'), passwordInput = $('loginPassword');
  if (!auto && phoneInput) { phoneInput.value = ''; paintLoginKind(); }
  if (passwordInput) passwordInput.value = '';
  // Revoke the captured session without delaying the UI sign-out. The normal
  // api() epoch guard would intentionally cancel this call during logout.
  const leavingUser = window.fbAuth && window.fbAuth.currentUser;
  if (leavingUser) leavingUser.getIdToken().then(token => {
    // AbortSignal.timeout() does not exist on older phones: a throw here would skip the server logout and leave the token valid for hours.
    const ac = new AbortController(); setTimeout(() => ac.abort(), 5000);
    return fetch(API_BASE + '/auth/session/logout', { method:'POST', headers:{Authorization:'Bearer ' + token}, signal: ac.signal });
  }).catch(() => {});
  _memberSession.clear();
  window._triedAutoSignIn = true;
  if (!auto) { try { sessionStorage.setItem('choco_relogin_required', '1'); } catch (_) {} }
  stopLiveRefresh();
  STATE.authEpoch++;
  Object.assign(STATE, { account: null, investments: null, teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null });
  clearCachedState();
  // an open popup or sheet belongs to the page that is going away: it stayed on top of the sign-in screen
  try { while (UI.dialog) uiDialogClose(false); uiCloseSheets(true); } catch (_) {}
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
    if (!(isLoginName(phone.value) || cleanPhone(phone.value)) || !pass.value || window._loginInProgress || window._logoutPromise) return;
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
// to wait on about 1.3 MB of JSON, and 900 KB of it was /public/choco-images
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
var _artPromise = null;
async function boot(){
  // Fired together so Home receives its first data before it paints. The activity ticker is the server's own feed, never generated here.
  const pSettings = api('/public/settings'), pProducts = api('/public/products');
  const pBanner = api('/public/banner');
  // The pictures the owner uploaded for this country: the list is a few hundred bytes (one address per picture, see ui/02-art.js), so it is fetched with
  // everything else and the page is painted with it. The copy kept from the last visit paints first, so a repeat visit never flashes the built-in art.
  artLoadCached(); artApplyStatic();
  _artPromise = loadArt(true).catch(() => false);
  const [s, p, b] = await Promise.all([ pSettings, pProducts, pBanner, withTimeout(_artPromise, 2500) ]);
  STATE.settings = s.status === 'success' ? s.settings : {};
  // The region that owns this address, so sign-up and the product list read in the right currency before anybody has signed in.
  // Replaced by the MEMBER's own region the moment /account lands (enterApp).
  if (s.status === 'success') { applyRegion((s.settings || {}).region); }
  applyBrandName();
  STATE.products = p.status === 'success' ? p.products : [];
  STATE.homeBanner = (b.status === 'success' && b.image) ? b.image : null;
}
// Bounds how long the loading screen will wait on boot() -- a slow/stuck
// settings call must never strand a member on the spinner
// forever; past this cap the app proceeds with whatever boot() has (or
// hasn't) filled in yet, same as before this change.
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
    let ref = search.get('ref');
    if (!ref && location.hash) {
      const qIdx = location.hash.indexOf('?');
      if (qIdx !== -1) ref = new URLSearchParams(location.hash.slice(qIdx + 1)).get('ref');
    }
    // <origin>/refCode=<code>, read straight off the path. Checked after the
    // two forms above only because they're cheaper to test, not because
    // either older form is the fallback -- every one of them is kept working
    // on purpose: links already sent to real people are out of our hands and
    // must not start failing.
    if (!ref) {
      const m = /\/(?:ref)?[cC]ode=([^/?#]+)/.exec(location.pathname);   // the short form <origin>/code=<code>, and the older <origin>/refCode=<code>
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
    STATE.refCode = ref;
    // Referral codes are case-sensitive on the server (exact-match lookup,
    // e.g. "QcNBht") -- must NOT be uppercased/lowercased here or a real
    // code silently stops matching.
    $('regReferral').value = ref;
    showAuthTab('register');
  } catch (_) {}
}
// Whether Sign Up demands a referral code. The server decides (it resolves
// the admin setting AND whether any member exists yet) and publishes the
// answer as settings.referralRequired; this is only the reader.
// Default TRUE when settings haven't loaded, so a failed settings fetch can
// never quietly turn the requirement off -- the server would reject the
// sign-up anyway, and this way the app says so up front.
// Pulls the public settings while the member is still on the auth screen,
// purely so the Sign Up form can tell the truth about the referral field.
// Failure is silent and simply leaves the field required -- the server is
// the real gate either way.
async function loadAuthSettings(){
  try {
    const s = await api('/public/settings');
    if (s && s.status === 'success') { STATE.settings = s.settings || {}; applyRegion(STATE.settings.region); applyBrandName(); }
  } catch (_) {}
  updateReferralFieldHint();
  applyOtpVerificationUi();
}
function referralIsRequired(){
  const st = STATE.settings || {};
  return st.referralRequired !== false;
}
// Owner: "when l disable otp verification system the functions go away
// completely ie put code field, and on reset it shows support email, on
// payout account it shows support email, so l just toggle and system
// switches." One admin setting (settings.otpVerificationEnabled, default
// true so nothing already live changes behavior until it's actually
// flipped) governs all three OTP-gated flows at once. Default TRUE before
// settings load, same reasoning as referralIsRequired() -- a failed
// settings fetch must never silently turn a security step off.
// Owner: "remove OTPs". There are no SMS codes any more (registration, payout accounts, password reset);
// the server forces the setting off too (FORCED_SETTINGS).
function otpVerificationEnabled(){ return false; }
// Registration just drops its OTP step when the toggle is off (a brand-new
// account has no existing identity to protect) -- see doRegister()'s own
// branch. Saving a payout account is also unchanged apart from the code step
// disappearing -- see submitWallet(). Forgot Password is the exception: it
// hands an existing account to whoever asks, so it keeps requesting a code
// whatever the toggle says.
function applyOtpVerificationUi(){
  const regRow = $('regOtpRow');
  if (regRow) regRow.style.display = otpVerificationEnabled() ? '' : 'none';
}
// Says out loud whether the box must be filled, instead of leaving members
// to discover it by being rejected. Runs whenever the auth screen paints.
function updateReferralFieldHint(){
  const input = $('regReferral');
  if (!input) return;
  const required = referralIsRequired();
  input.placeholder = required ? 'Referral code' : 'Referral code (optional)';
  // The label above the box carries its own "(optional)" word. It used to be fixed in the page, so a required code still read "(optional)" there while the box and the error said it was needed.
  const optWord = $('regReferralOpt');
  if (optWord) optWord.style.display = required ? 'none' : '';
  const hint = $('regReferralHint');
  if (hint) {
    // Owner: "don't replace it with any word down... let only optional in
    // box be there only" -- the field's OWN placeholder already reads
    // "Referral code (optional)" when it isn't required; a separate
    // "Optional." line underneath just repeated that same word a second
    // time. Nothing shows here at all in that case now -- hidden outright
    // (not just emptied), so no blank line is left behind either.
    if (required) {
      hint.textContent = 'Referral code is required';
      hint.style.display = '';
    } else {
      hint.textContent = '';
      hint.style.display = 'none';
    }
  }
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
  return !!(s && s.openingCountdownEnabled && Number(s.openingCountdownAt) > Date.now());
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
    const remaining = targetMs - Date.now();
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
async function maybeShowOpeningGate(){
  if (!STATE.settings) await withTimeout(_bootPromise, 6000);
  if (!isOpeningGateActive()) return false;
  $('loadingScreen').style.display = 'none';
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
    $('loadingScreen').style.display = 'none';
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Log in');
  });
}
window.addEventListener('snow-auth', ev => onMemberAuth(ev.detail));
// The sign-in script announces who is signed in (or nobody) once, as soon as the page is parsed. This code is unpacked a little later, and on
// a slow or busy phone it can be MORE than a little later: then that announcement happened before anyone was listening and nothing would ever
// take the loading screen down. If it already fired, take it from the sign-in script directly.
if (window._chocoAuthFired && window.fbAuth) onMemberAuth(window.fbAuth.currentUser);
async function processMemberAuth(user){
  // Ignore repeated notifications only after the account is actually open.
  // Failed account setup must remain retryable for the same member id.
  if (user && STATE.user && user.uid === STATE.user.uid && STATE.account && $('app').style.display !== 'none') return;
  // Also bump here (not just doLogout()) -- this is what actually fires when
  // a DIFFERENT user logs in right after, and it's the guard that matters if
  // the session ever drops us out without doLogout()
  // having run first.
  STATE.authEpoch++;
  STATE.user = user;
  if (user) {
    try {
      const token = await user.getIdTokenResult();
      if (STATE.user !== user) return;
      const started = Number(token.claims.auth_time) * 1000;
      if (!_memberSession.begin(user.uid + ':' + started, started, false)) return;
      try { sessionStorage.removeItem('choco_relogin_required'); } catch (_) {}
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
    $('loadingScreen').style.display = 'none';
    $('app').style.display = 'none';
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Log in');
    setBtnLoading('regBtn', false, 'Create account');
    // Sign Up needs to know whether a referral code is required BEFORE
    // anyone submits, and boot() (which normally loads settings) only runs
    // after sign-in. Without this the screen would fall back to "required"
    // and the very first account could never be created.
    loadAuthSettings();
    return;
  }
  $('authScreen').style.display = 'none';
  $('loadingScreen').style.display = 'flex';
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
  document.documentElement.style.overflow = ""; document.body.style.overflow = "";
  // Fire-and-forget, both branches below: a card deposit the member never
  // returned to the app to see resolved (they closed the tab, lost signal,
  // whatever) picks back up here on the NEXT open, however long that is.
  resumePendingCardDeposit();
  setTimeout(() => { try { window.resumeWavePay(); } catch (_) {} }, 1200);   // back on the Wave payment pages where they left off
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
  $('loadingScreen').style.display = 'none';
  $('app').style.display = '';
  resetAuthScreen();
  uiGo('home', null, { replace: true, fast: true });
  maybeAnnounceOnEntry();
  if (window._pendingLoginSuccess) { window._pendingLoginSuccess = false; notify(t('Login successful ✓')); }
  refreshAppDataInBackground(uid);
}
// Shared by both bootFromNetwork() branches below -- retries /register,
// which self-heals a missing profile doc and is a safe no-op if already
// done. A typo'd referral code (now that it's a hand-editable box, not just
// a silent value from ?ref=) must NOT sign the member back out -- their
// The login already exists at this point with no profile doc
// yet, so a sign-out here would strand them: retrying register later hits
// "email already in use" and they're locked out for good (the exact
// ghost-account trap Round-something-earlier already fixed once). Retry
// once with the referral dropped instead; everything else (PIN, welcome
// bonus) still goes through.
async function registerCurrentUser(pin, phone, otpTicket){
  let reg = await post('/register', { referralCode: STATE.refCode || '', pin: pin || '', phone: phone || '', otpTicket: otpTicket || '', username: STATE.regUsername || '' });
  // Dropping the code and carrying on is only valid while a code is
  // OPTIONAL. Once it is required (the normal state, as soon as the platform
  // has members) retrying with an empty code just earns a REFERRAL_REQUIRED
  // rejection, so the member is told to correct the code instead. That is
  // recoverable rather than a dead end: their login now exists,
  // and tapping Sign Up again with the same number and password takes
  // doRegister()'s email-already-in-use branch, which signs them in and
  // finishes this same registration with the corrected code.
  if (reg.status === 'error' && reg.code === 'BAD_REFERRAL' && STATE.refCode && !referralIsRequired()) {
    notify(reg.message || t('That referral code is invalid. Continuing without it.'));
    STATE.refCode = '';
    reg = await post('/register', { referralCode: '', pin: pin || '', phone: phone || '', otpTicket: otpTicket || '', username: STATE.regUsername || '' });
  }
  return reg;
}
// A member signed in to an account whose sign-up never finished (the login
// account exists but the profile was never completed -- classically a mistyped
// referral code, or the app closing mid-sign-up). Login cannot finish it: with
// OTP on it needs a fresh verified code, and the referral code has to be
// right. Before, they were left on the Log In screen with "Please verify your
// phone number first." and no way to tell what to do. Now: say what happened,
// sign them out cleanly, and open Sign Up with their number already filled in.
// Re-submitting it takes doRegister()'s existing "email already in use" path,
// which signs in and finishes this same registration.
var SIGNUP_UNFINISHED_CODES = ['OTP_REQUIRED', 'REFERRAL_REQUIRED', 'BAD_REFERRAL', 'BAD_REFERRAL_REGION', 'USERNAME_TAKEN', 'INVALID_USERNAME'];
async function abandonUnfinishedSignup(reg){
  $('loadingScreen').style.display = 'none';
  if (SIGNUP_UNFINISHED_CODES.indexOf(reg.code) === -1) {
    notify(reg.message || 'Could not complete registration');
    $('authScreen').style.display = '';
    setBtnLoading('regBtn', false, 'Create account');
    return;
  }
  const local = localDigits(String((STATE.user && STATE.user.email) || '').split('@')[0]);
  window._pendingLoginSuccess = false;
  await window.fbSignOut();
  $('authScreen').style.display = '';
  showAuthTab('register');
  if (local && $('regPhone')) $('regPhone').value = (keepsLeadZero() ? '' : '0') + local;
  if ($('regReferral') && STATE.refCode) $('regReferral').value = STATE.refCode;
  if ($('regUsername') && STATE.regUsername) $('regUsername').value = STATE.regUsername;
  setBtnLoading('regBtn', false, 'Create account');
  notify(reg.code === 'OTP_REQUIRED'
    ? 'Your sign-up was not finished. Verify your number below to finish creating your account.'
    : (reg.message || 'Your sign-up was not finished.') + ' Complete your sign-up below.');
}
async function bootFromNetwork(uid){
  // Was `!!window._pendingRegOtpTicket` -- broke the moment OTP verification
  // could be off (that ticket is always null then, since no /auth/otp/verify
  // call ever happens). _pendingRegPhone is set unconditionally by
  // doRegister() right before the account is created, regardless of the
  // OTP toggle, so it's the correct "did I just register in this tab"
  // signal for both the fast-path skip below and the signupFlow toast.
  const signupFlow = !!window._pendingRegPhone;
  let r;
  // subagent-audit-caught: a brand-new registration always paid for a
  // GUARANTEED-to-fail /account call first (the profile doc genuinely
  // doesn't exist yet the instant after the account is created), THEN
  // /register, THEN a second /account -- three sequential network round
  // trips before the real prefetch even started, on every single signup --
  // owner: "the startup loader should load all data, and should be fast...
  // no taking long." doRegister() sets _pendingRegPin/_pendingRegPhone
  // right before creating the account, so their presence here
  // reliably means this boot is for a registration that JUST happened in
  // THIS tab -- skip straight to /register instead of wasting a call
  // already known to fail. Captured into locals and cleared immediately so
  // a later re-login in the same tab session (no page reload) never
  // wrongly takes this shortcut again.
  if (window._pendingRegPhone) {
    const pin = window._pendingRegPin, phone = window._pendingRegPhone, otpTicket = window._pendingRegOtpTicket;
    const reg = await registerCurrentUser(pin, phone, otpTicket);
    // The session changed while /register was in flight (a second sign-in
    // event for the same account, or a logout): whatever replaced it owns the
    // screen now. Treating this as a failure would sign the member out of the
    // very session that is opening.
    if (reg.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (reg.status !== 'success' && reg.status !== 'already_done') {
      $('loadingScreen').style.display = 'none';
      notify(reg.message || 'Could not complete registration');
      $('authScreen').style.display = '';
      setBtnLoading('regBtn', false, 'Create account');
      return;
    }
    window._pendingRegPin = ''; window._pendingRegPhone = ''; window._pendingRegOtpTicket = '';
    r = await api('/account');
  } else {
    r = await api('/account');
    if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (r.status === 'error' && (r.code === 'NOT_FOUND' || r.code === 'REGISTRATION_REQUIRED' || r.message === 'User not found')) {
      // Ghost account (the login exists, our profile never finished in
      // an earlier session -- e.g. a crash/reload between account creation
      // and /register finishing) -- self-heal the same way.
      const reg = await registerCurrentUser(window._pendingRegPin || '', window._pendingRegPhone || '', window._pendingRegOtpTicket || '');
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
  if (r.status === 'error') {
    $('loadingScreen').style.display = 'none';
    if (r.code === 'BANNED') { notify(r.message); await window.fbSignOut(); return; }
    // The app opened with a saved session and the server could not be reached:
    // that is not a reason to throw the session away. Keep it, say so, and let
    // them try again. Only a real refusal (banned, expired, rejected) signs out.
    if (r.code === 'NETWORK' && !window._pendingLoginSuccess) { showRetryScreen(r.message); return; }   // a restored session survives a down server; a fresh log-in that cannot finish still goes back to the log-in screen with the message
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
  await withTimeout(_bootPromise, 6000);
  $('loadingScreen').style.display = 'none';
  $('app').style.display = '';
  resetAuthScreen();
  uiGo('home', null, { replace: true, fast: true });
  maybeAnnounceOnEntry();
  if (signupFlow) { window._pendingLoginSuccess = false; notify(t('Registration successful ✓')); }
  else if (window._pendingLoginSuccess) { window._pendingLoginSuccess = false; notify(t('Login successful ✓')); }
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
    try { uiOnAccountChanged(); } catch (_) {}
  } catch (_) {}
}

// ── THE LIVE LOOP ──
// One timer for the whole app: refreshes the account every beat (the wallet figure follows the member everywhere), settings on a slower beat, and
// whatever the open page declares in its `live` hook. It only READS; no money endpoint is ever called from here. _liveGen invalidates work in
// flight when the member signs out, and a hidden tab never polls.
var _liveTimer = null, _liveBusy = false, _liveDelay = 0, _liveSigs = {}, _liveGen = 0;
var LIVE_MS = 1000, LIVE_MAX_MS = 60000;
var LIVE_TEAM_MS = 30000, _liveTeamAt = 0;
var LIVE_SETTINGS_MS = 30000, _liveSettingsAt = 0;
function livePollMs(){
  const s = Number((STATE.settings || {}).livePollMs);
  return Math.max(1000, Number.isFinite(s) && s > 0 ? s : LIVE_MS);
}
// True the first time it sees a given payload, and whenever it changes after that. Keyed per feed.
function liveChanged(key, value){
  const s = JSON.stringify(value);
  if (_liveSigs[key] === s) return false;
  _liveSigs[key] = s;
  return true;
}
function stopLiveRefresh(){
  _liveGen++;
  clearTimeout(_liveTimer); _liveTimer = null; _liveBusy = false;
  _liveDelay = 0; _liveSigs = {}; _liveTeamAt = 0; _liveSettingsAt = 0;
}
function scheduleLive(gen, ms){
  clearTimeout(_liveTimer);
  _liveTimer = setTimeout(() => liveTick(gen), ms);
}
async function liveTick(gen){
  if (gen !== _liveGen) return;
  if (document.hidden || _liveBusy) { scheduleLive(gen, livePollMs()); return; }
  _liveBusy = true;
  let ok = true;
  try { ok = await liveRefreshVisible(); } catch (_) { ok = false; }
  _liveBusy = false;
  if (gen !== _liveGen) return;
  // Steady cadence while the backend answers; exponential backoff while it does not.
  _liveDelay = ok ? livePollMs() : Math.min(LIVE_MAX_MS, Math.max(livePollMs(), _liveDelay || 0) * 2);
  scheduleLive(gen, _liveDelay);
}
async function liveRefreshVisible(){
  if (!STATE.user) return true;
  let ok = true;
  const acc = await api('/account');
  if (acc.status === 'success') {
    STATE.account = acc.account;
    if (liveChanged('account', acc.account)) { try { uiOnAccountChanged(); } catch (_) {} }
  } else ok = false;
  if (Date.now() - _liveSettingsAt >= LIVE_SETTINGS_MS) {
    _liveSettingsAt = Date.now();
    const sr = await api('/public/settings');
    if (sr.status === 'success') {
      const changed = liveChanged('settings', sr.settings);
      STATE.settings = sr.settings || {};
      if (changed) { applyBrandName(); try { uiOnSettingsChanged(); } catch (_) {} }
    } else { _liveSettingsAt = 0; ok = false; }
  }
  if (ok) loadUnread();   // the bell and the message that pops up, on every page (at most every 4 seconds)
  // the open page's own data
  const def = UI_PAGES[UI.cur];
  if (def && def.live && !UI.sheets.length && !UI.dialog) {
    const cur = UI.cur, seq = UI.seq;
    const changed = await def.live(UI.params || {});
    if (changed === false) ok = false;
    else if (changed === true && cur === UI.cur && seq === UI.seq && !UI.sheets.length && !UI.dialog && !uiFormBusy()) uiRepaint(true);
  }
  return ok;
}
function startLiveRefresh(){
  _liveGen++;
  _liveDelay = livePollMs();
  scheduleLive(_liveGen, _liveDelay);
}
// Coming back to the app refreshes it at once.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && _liveTimer) { _liveDelay = livePollMs(); scheduleLive(_liveGen, 0); }
});

// The Invite link points at the app's own address in the short form <origin>/code=<code>.
function refreshShareHost(){ STATE.shareHost = ''; return Promise.resolve(); }
function shareOrigin(){
  const d = String((STATE.settings || {}).shareDomain || '').toLowerCase();
  const h = location.hostname.toLowerCase();
  if (!d || location.protocol !== 'https:' || !(h === d || h.endsWith('.' + d))) return location.origin;
  return 'https://app.' + d;
}



// The only two mobile-money names this app has ever offered -- anything
// else in a `network` field is a bank name, validated as real (against
// MarzPay's own live list) at the moment it was bound. No client-side list
// membership check needed to tell the two apart; this one distinction is
// definitional, not a lookup.
// Owner: "put Wave only in all". A withdrawal account is a Wave wallet (a phone number). MTN / Airtel are still read as wallets
// so an account saved long ago still displays.
function payoutProviders(){ return (REGION && REGION.payoutProviders && REGION.payoutProviders.length) ? REGION.payoutProviders : ['Wave']; }

function isMobileMoneyNetwork(network){ return network === 'Wave' || network === 'MTN Mobile Money' || network === 'Airtel Money'; }


function walletLocalPhone(phone){
  let d = String(phone || '').replace(/\D/g, '');
  const dc = dial();
  if (d.slice(0, dc.length) === dc && d.length > localLen()) d = d.slice(dc.length);
  if (keepsLeadZero()) return d;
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



// The one oninput handler for #walPhone regardless of what is currently
// selected -- checks the CURRENT provider each keystroke rather than
// needing pickProvider() to swap handlers. Mobile money still gets the
// digit-only, region-length-capped treatment sanitizePhoneInput() already
// did; a bank account number gets neither (owner: "some bank account
// exceed character limit so no capping of characters please") -- just
// trimmed of accidental whitespace, everything else passed through as typed.
window.handleWalDestInput = function(el){
  if (el.id === 'walAcct') { if (/[^A-Za-z0-9]/.test(el.value)) el.value = el.value.replace(/[^A-Za-z0-9]+/g, ''); return; }
  sanitizePhoneInput(el);
};
















































function unlockBodyScroll(){
  document.documentElement.style.overflow = '';
  document.body.style.overflow = '';
}

function tzOffMs(){ const m = REGION && REGION.utcOffsetMin; return (m == null ? 180 : Number(m)) * 60000; }














// Self-terminating, same idiom as startPlanCountdowns(): the tick just stops
// itself once #checkinBtn's countdown attribute is gone (sheet closed or
// re-rendered), no separate close-hook needed. Once the cooldown genuinely
// reaches zero, flips the button live to its claimable state -- no manual
// refresh/reopen needed to see the app catch up.





function recordsRowAmount(t){
  if (t.displayAmount !== undefined && t.displayAmount !== null) return Number(t.displayAmount) || 0;
  if ((Number(t.amount) || 0) === 0 && t.description) {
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
var CARD_DEPOSIT_STORAGE_KEY = 'choco_pending_card_deposit';
window.doCardDeposit = async function(){
  const btn = $('cardGoBtn');
  if (!btn || btn.disabled) return;
  const amount = parseMoneyInput(($('cardAmount') || {}).value);
  if (!amount || amount <= 0) return notify('Enter the amount you want to add');
  const s = STATE.settings || {};
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX(s.minDeposit));
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Starting…';
  const r = await post('/deposit/card/submit', { amount: amount });
  if (r.status !== 'success' || !r.redirectUrl) {
    btn.disabled = false; btn.textContent = label;
    return notify(r.message || 'Could not start the card payment');
  }
  try { localStorage.setItem(CARD_DEPOSIT_STORAGE_KEY, r.depositId); } catch (e) {}
  location.href = r.redirectUrl;
};
// Called once per app open (see enterApp()). Fire-and-forget: nothing else
// on screen depends on this resolving, and a member with no pending card
// payment (the overwhelming common case) pays for one harmless, near-instant
// localStorage read and nothing more.
var _resumeDepTimer = null;
async function resumePendingCardDeposit(){
  let depositId;
  try { depositId = localStorage.getItem(CARD_DEPOSIT_STORAGE_KEY); } catch (e) { return; }
  if (!depositId || _resumeDepTimer) return;   // one check loop at a time: it is started by opening the app AND by coming back to it
  // The confirmation can land a few seconds after the member is back, so this looks for about a minute. Still pending after that: the
  // key stays, the next return to the app looks again, and the server keeps asking the provider by itself.
  let attempts = 0;
  const forget = () => { _resumeDepTimer = null; try { if (localStorage.getItem(CARD_DEPOSIT_STORAGE_KEY) === depositId) localStorage.removeItem(CARD_DEPOSIT_STORAGE_KEY); } catch (e) {} };
  const tick = async () => {
    attempts++;
    try {
      if (!STATE.user) { _resumeDepTimer = null; return; }
      const r = await post('/deposit/marzpay/status', { depositId: depositId });
      if (r.status === 'success' && r.state === 'matched') {
        forget(); fireConfetti();
        notify('Payment completed! Credited to your balance.');
        // paid: from the recharge pages the member is taken back to Home
        if (UI.cur === 'deposit' || UI.cur === 'depositpay') uiGo('home', null, { replace: true });
        loadAccount(0).then(() => uiPatchBalances()).catch(() => {});
        await refreshTransactionsCache();
        if (STATE.page === 'home') renderHome();
        return;
      }
      if (r.status === 'success' && r.state === 'failed') { forget(); notify(r.message || 'The payment did not complete.'); return; }
    } catch (e) {}
    _resumeDepTimer = attempts >= 12 ? null : setTimeout(tick, 5000);
  };
  _resumeDepTimer = setTimeout(tick, 1000);
}
// Back from the payment page without a fresh start of the app (the phone's Back button, or another tab closed): look right away.
window.addEventListener('pageshow', e => { if (e.persisted && STATE.user) resumePendingCardDeposit(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && STATE.user) resumePendingCardDeposit(); });
var _usdtIntent = null;
function updateUsdtConversion(){
  const s = STATE.settings || {};
  const rate = Number(s.usdtRate) || 0;
  const amt = parseFloat(($('usdtAmt') || {}).value) || 0;
  const el = $('usdtUgxPreview');
  if (el) el.textContent = fmtUGX(Math.round(amt * rate));
  // Changing the amount after getting a payment amount makes that amount stale.
  if (_usdtIntent && Math.round(amt * 100) !== Math.round(_usdtIntent.base * 100)) {
    _usdtIntent = null;
    const box = $('usdtPayBox'); if (box) box.style.display = 'none';
  }
}
window.updateUsdtConversion = updateUsdtConversion;
window.copyUsdtAddress = function(){
  const el = $('usdtAddrDisplay');
  const addr = el && el.textContent;
  if (!addr) return;
  copyText(addr);
};
window.copyUsdtExact = function(){
  if (_usdtIntent) copyText(_usdtIntent.exact);
};
window.doUsdtIntent = async function(){
  const s = STATE.settings || {};
  const btn = $('usdtIntentBtn');
  if (!btn || btn.disabled) return;
  const amtUsdt = parseFloat(($('usdtAmt') || {}).value);
  if (!amtUsdt || amtUsdt <= 0) return notify('Enter the USDT amount you want to send');
  const amtUgx = Math.round(amtUsdt * (Number(s.usdtRate) || 0));
  if (amtUgx < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX(s.minDeposit));
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Getting your amount…';
  const r = await post('/deposit/usdt/intent', { amountUsdt: amtUsdt });
  btn.disabled = false; btn.textContent = label;
  if (r.status !== 'success') return notify(r.message || 'Could not get your payment amount');
  _usdtIntent = { id: r.intentId, exact: r.exactAmount, base: Math.round(amtUsdt * 100) / 100, address: r.walletAddress, expiresAt: r.expiresAt };
  const ex = $('usdtExactDisplay'); if (ex) ex.textContent = r.exactAmount + ' USDT';
  const ad = $('usdtAddrDisplay'); if (ad && r.walletAddress) ad.textContent = r.walletAddress;
  const mins = Math.max(1, Math.round((Number(r.expiresAt) - Date.now()) / 60000));
  const hint = $('usdtExpiryHint'); if (hint) hint.textContent = 'This amount is reserved for you for about ' + mins + ' minutes.';
  const box = $('usdtPayBox'); if (box) box.style.display = 'block';
};
window.doUsdtDeposit = async function(){
  const s = STATE.settings || {};
  const btn = $('usdtGoBtn');
  if (!btn || btn.disabled) return;
  if (!_usdtIntent) return notify('Tap Get payment amount first');
  const txid = ($('usdtTxid') || {}).value.trim();
  if (!txid) return notify('Enter the transaction hash (TXID)');
  const label = btn.textContent;
  // The server itself checks the transaction a few times before answering
  // (see resolveUsdtDeposit server-side) -- this button legitimately takes
  // a few seconds, which "Checking payment…" makes honest rather than just
  // a generic spinner.
  btn.disabled = true; btn.textContent = 'Checking payment…';
  const r = await post('/deposit/usdt/submit', { intentId: _usdtIntent.id, txid: txid });
  btn.disabled = false; btn.textContent = label;
  if (r.status !== 'success') return notify(r.message || 'Could not submit your recharge');

  if (r.state === 'rejected') {
    // The hash stays as typed so the member can see what was declined.
    return notify(r.message || 'Payment declined.');
  }

  if (r.state === 'matched') {
    _usdtIntent = null;
    fireConfetti();
    notify('Payment completed! Credited to your balance.');
    closeSheet({ fromAction: true });
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    return;
  }
  // Still verifying (rare -- the synchronous check above already resolves
  // most real deposits) -- keep checking a while longer so a slightly
  // slower confirmation still ends with a clear result. If it's somehow
  // still open after this, the server keeps retrying on its own (up to 15
  // minutes) regardless of whether anyone is watching.
  notify(r.message || 'Submitted. Verifying on-chain…');
  pollUsdtDepositStatus(r.depositId);
};
var _usdtPollTimer = null;
function pollUsdtDepositStatus(depositId){
  if (_usdtPollTimer) clearInterval(_usdtPollTimer);
  var attempts = 0;
  _usdtPollTimer = setInterval(async function(){
    attempts++;
    const r = await post('/deposit/usdt/status', { depositId: depositId });
    if (r.status === 'success' && r.state === 'matched') {
      clearInterval(_usdtPollTimer); _usdtPollTimer = null;
      fireConfetti();
      notify('Payment completed! Credited to your balance.');
      await refreshTransactionsCache();
      if (STATE.page === 'home') renderHome();
      return;
    }
    if (r.status === 'success' && r.state === 'rejected') {
      clearInterval(_usdtPollTimer); _usdtPollTimer = null;
      notify(r.message || 'Payment declined.');
      return;
    }
    if (attempts >= 6) { clearInterval(_usdtPollTimer); _usdtPollTimer = null; } // server keeps retrying regardless; stop bothering the member
  }, 5000);
}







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



// ── CONFETTI ── owner: "high quality confetti sparklings bursting and
// dropping down allover the page on payment success on all methods."
// One shared function, called from every deposit rail's own success path
// (setDepositStatusSuccess() below covers Mobile Money + Card, which share
// this one modal; doUsdtDeposit()/pollUsdtDepositStatus() call it directly
// for USDT, which never uses this modal at all).
//
// Plain canvas, zero dependencies -- matches this codebase's own standing
// preference (see static-server.js's own "ZERO DEPENDENCIES on purpose"
// note) over pulling in a confetti library for one animation. A fixed,
// full-viewport, pointer-events:none canvas overlay so it never blocks a
// tap on the Close/Back button underneath it. Two particle sets for the
// "bursting AND dropping down all over" brief: an upward burst from
// bottom-center (the "bursting" half) plus a wide rain of pieces already
// falling from above the top edge (the "dropping down allover the page"
// half), both under the same gravity so the burst pieces arc over and
// join the rain by the time they fade out. Respects prefers-reduced-motion
// -- skipped entirely for anyone who has that on, same as this app's
// existing spinners already do.
function fireConfetti(){
  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let canvas = document.getElementById('confettiCanvas');
    if (canvas) canvas.remove(); // a rapid second success (rare, but possible) restarts cleanly rather than layering two loops
    canvas = document.createElement('canvas');
    canvas.id = 'confettiCanvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;z-index:99999;pointer-events:none;';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    if (!ctx) { canvas.remove(); return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let W = window.innerWidth, H = window.innerHeight;
    function resize(){
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr;
      canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);
    // Amber/red/gold, plus white -- Choco's own palette, not generic
    // party colours, so this still looks like it belongs to the app.
    const COLORS = ['#e30613', '#f5a000', '#ffb000', '#1a7a3e', '#2f6fd6', '#ffffff'];
    const particles = [];
    function makePiece(x, y, vx, vy, burst){
      return {
        x, y, vx, vy, burst,
        w: 5 + Math.random() * 6, h: 8 + Math.random() * 9,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        rot: Math.random() * Math.PI * 2, vrot: (Math.random() - 0.5) * 0.35,
        shape: Math.random() < 0.45 ? 'circle' : 'rect',
      };
    }
    // The rain: falling from above the visible top edge, spread across the
    // full width -- "dropping down allover the page".
    for (let i = 0; i < 140; i++) {
      particles.push(makePiece(
        Math.random() * W, -20 - Math.random() * H * 0.6,
        (Math.random() - 0.5) * 1.6, 2 + Math.random() * 2.5, false
      ));
    }
    // The burst: fired upward/outward from bottom-center -- "bursting".
    for (let i = 0; i < 70; i++) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 1.6;
      const speed = 7 + Math.random() * 9;
      particles.push(makePiece(
        W / 2 + (Math.random() - 0.5) * 100, H * 0.72,
        Math.cos(angle) * speed, Math.sin(angle) * speed, true
      ));
    }
    const GRAVITY = 0.16, DURATION = 4200, start = performance.now();
    function frame(now){
      const elapsed = now - start;
      ctx.clearRect(0, 0, W, H);
      const fade = Math.max(0, 1 - elapsed / DURATION);
      for (const p of particles) {
        p.vy += GRAVITY * (p.burst ? 0.55 : 0.3);
        if (p.burst) p.vx *= 0.985;
        p.x += p.vx; p.y += p.vy; p.rot += p.vrot;
        if (p.y - 20 > H) continue; // off the bottom -- skip drawing, still fades on schedule with the rest
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = fade;
        ctx.fillStyle = p.color;
        if (p.shape === 'rect') ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        else { ctx.beginPath(); ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2); ctx.fill(); }
        ctx.restore();
      }
      if (elapsed < DURATION) requestAnimationFrame(frame);
      else { window.removeEventListener('resize', resize); canvas.remove(); }
    }
    requestAnimationFrame(frame);
  } catch (e) {}
}
window.fireConfetti = fireConfetti;





// ── Shared by the Wave pages: the page root, the small toast, the clock timer and the Back key ──
// (The old bank / Telebirr "copy the account, paste the SMS" pages are gone: Wave is the only way to recharge.)
var _mp = { amount: 0, channels: [], order: null, stage: '', pushed: 0, timer: 0, ignorePop: false, busy: false, toastT: 0 };
function mpRoot(){
  let el = $('mpFlow');
  if (!el) {
    el = document.createElement('div');
    el.id = 'mpFlow';
    document.body.appendChild(el);
  }
  return el;
}
function mpToast(msg){
  let el = $('mpToast');
  if (!el) { el = document.createElement('div'); el.id = 'mpToast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = t(msg);
  el.classList.add('show');
  clearTimeout(_mp.toastT);
  _mp.toastT = setTimeout(() => el.classList.remove('show'), 1800);
}
function mpStopTimer(){ if (_mp.timer) { clearInterval(_mp.timer); _mp.timer = 0; } }
function mpCloseRoot(){
  mpStopTimer();
  const el = $('mpFlow');
  if (el) { el.classList.remove('show'); el.innerHTML = ''; }
  document.body.classList.remove('mp-open');
  _mp.stage = ''; _mp.order = null;
  wvForget();
}
// Closes the pages and unwinds the history entries this flow pushed.
window.mpClose = function(){
  const n = _mp.pushed; _mp.pushed = 0;
  mpCloseRoot();
  if (n > 0) { _mp.ignorePop = true; try { history.go(-n); } catch(_){} setTimeout(() => { _mp.ignorePop = false; }, 400); }
};
window.addEventListener('popstate', () => {
  if (_mp.ignorePop || !_mp.stage) return;
  if (_mp.stage === 'wres') { _mp.pushed = Math.max(0, _mp.pushed - 1); wvSheetClose(true); wvPayPage(); return; }
  _mp.pushed = 0; mpCloseRoot();
});
// The recharge form calls this: the Wave pages are the only recharge pages.
window.openManualPayFlow = function(amount){ return window.openWavePayFlow(amount); };
// ── WAVE PAYMENT PAGES (Côte d'Ivoire) ──
// Owner's screenshots and two screen recordings of the payment pages (411 css px wide, 2.625 device px per css px): a ring loader,
// then three dots, then the pay page (30 minute clock, amount, the Wave row, the wallet number, Soumettre), a "Traitement en cours..."
// card, and the result page with two tabs -- Ouvrir l'application (Wave's own link) and Scanner le code QR (the QR the admin
// uploaded, the member's transaction number). English or French (the pill at the top, the choice is remembered). Nothing is
// credited here: the claim goes to the admin Recharges tab (same as the SMS flow).
var WV_IMG_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGYAAABlCAYAAAC/S5bMAAAOEklEQVR42u2de3RU1b3HP/vMZDKTJyQKDUkQRBTBCouXhIeogA9cvKQGaFGwGOxdKL0uA3ZpoRZ6dfV6vbSo1btuW66EKwQULlfkUV0gECCtBAGhCCIkIUMMhLyTybzO7h/BlEgyc2Yyk3NI5vsXZPY5e5/9Ob/927/9OoJ2qleevMME9wPDgTuAvkAs0I3OrxqgHigCTgvBEQm7L2TIkyiKbM+NRTAXpR2UqcLLUwieAG4nohaSUCQk61BYc2GM+CbsYPockn28Xn4JPAFYIgj8yotgo6KwsihDnAo5mEEnpaWmgqUIXgJskfoOWG4hWeVsYEXZQ6I+JGB65cneZtggISNSv+2TgNOqSmbJveJ4u8Ck58lxwFage6RaQ6YGIZldPE585CuR0qaDz5OTgV0RKCFXjBRs7r1fPhmwxaTmyVEKfHq12xtRmDoGQjC7eIz4QBOYW/bKvqqJgoildIgaFYXRRaPFFz6bskEnpUU1kRuB0mGyqpLc2/Jlwvd/MLcIYyt5ERhxQwVzjQ14L5egOuqQ9TUgBCImHiUmHtPNaYhog/fuJf2dHv4NeK7Vpuxq8Pj3GyFOUetrqN/6Xzj2bcH11WFQvW10bUxYBo7ENn4mcVOzELY4w/obRWHEtU1aM5j0A/JPSH5q6JfL7aR23W+p2/R71LqqgK5VEpOJy3ye+DnZCHOU8Z5NsK1kjJjSAkyvvTLdZOKskYdZPMWnqVjxE1xnvmjXfSwDhpO0fB3mtP6GY6MKhtrHiKPNzl8x81MjQ3Ee3UdZ1sh2QwFwfXWYS1kjcZ04ZLiBAQWyWvTKhGSuUaG4TuZT/oupSEddSH1U+dJHcZ363GgdgVmDTkoLgNLnoBwA3GZIj1hRRvkvpiEbakPfgair5spLM1BrKoz0yMnVV5rGJBWv5H6jWkvVqmdRq8vDB/5KKVW/W2yoZ1ZEEw8F1ZhxS2P+Dhx7N4c9n4ZP1+P84jMDeZomHopsmg42nOo2vNFxeeWuMpCbaeKhCMEtRoPiPn+SxiN7Oiw/R/52PPZvjPL4tyClUAQkGLEZ86fevXuTmprqN11qaippaWl+egIqjZ//xSiPb+5VgE2RBhzad315wOfvy5cto/D8eYoKC/nZM8+0me7nixdTVFhIUWEhS7Kzfed5bL9hnj/aQ7xIz5PSaGBKZ6ThvVLa6m+JiYmUX76MyWQCoKamhqTkZFRVbZEuKiqKqspKbLamoT+Xy0X3pCQcDkfrr2lKH36Qa5jmLFUx3LiEo65NKAAxMTHNUABsNhtms/n6oReLhejo6Bb/t1qtbQ/5lBUjXY3G6TYbzvFf+Nq3NZWWsn3HP33Q2pwcXC7Xdenq6+vJ3bix+f+bt2yhsrLSp5/xXDxvmHowGw2M56L/5mTmzJnMnjULp9PJpg8+aDPdvHnz2LljB4qisH7DBk15R/W5MwKm1copOes3jdPp5L21a/3fy+MhZ926kObdZZsyr47xhNc4sYwBLSaAyjErMDZNMrk/jE6T9E8ClxfOXIH9JYIdZwWfXwRVhj7viI+5RiYBtyfD3T0kE/rC5H6S7q1MhI9Kg1FpkiWjJJcbYPtZwZ5COHZJcLaibVBa/FtHKXxxjKri2P9/uO1nsQ4Zj2XgPf67yk4H9ocS4HsxyXcanQYfzVKxBvk6NXrgkQ0Kf7O3Rd5M6id1Rph6Tg2Lxai1lVQsy6TxyO6mIFAI4udkk7jwVVAUH9Zyrk0oAAdL4NFchdwZKjfFBFamkhr4yVaFwxd9ORkP3m+LMKfpPz0VcucvnQ7Ksx9phtL0R0nt+69T8cpspNPhG4wf5ZfAkD8q/PmYQIupe1T4Q4FgxJ/9QDFYcxZyi6n6z0VtTtk2fPYhnvKL3PTqFpRuNwfdXa10wHM7Be8WCH58l2RKf8mt3f+55MflheNl8OFXgo2nBN8GMCttlA5ASMG4vzlO/a4cn2lcJw5x6ZkMkv99G1G3DPhedzWwOOLkZXh5j+DlPYKYKOhmbbKQSge41Ru7yxzSpqz2/dd9+ojmt7L0PJcXjcN5dF/I3tYGN1yshUv1wUMxUpAZOjBS0vjXndo7CDUVlL/wMA2frjdUM2IUHxMyMNLtDHjFiXQ7qVj5BNVrfo10u/CUFRsgwD2nyepvGB8j3a6gLa12zQrcpz4Hr0f3CpFuJ97LJZh69u4cFiOumSMJKvjTMJ3cUXIboEkNHZioaBCCziCP/WznAYPJjOWOYZ0CjGo/14nAALaJczoFGHfJ150LTNy0ZzDd1KtDHyApKYnsF15gz+7dFBcVUVRYyK5du3h20SLi4+ODbMr09zEhH112HttP+fOTkB532As/Z/Zs3nzzTZKSklr9vbS0lKysrBZrBDRVii2O1J1VevrM0K+SiR48jsR/XR32h/r54sXk5OS0CQUgJSWFrVu3sjArK7Aus6MOb8W3nacpa27Spi6ke/a7YYOzJDubVatWoSj+i28ymXjnnXeY9+STN1RzFrY5/9gpT4cFzvDhw1m5cmVgTZMQvPXWWwwYMCACJhxwrFYr699/H4sl8F2JsbGxrMvJ0WRloP8oc9hXyYQSztMLFtCvX7+grx86dCgzH3vshggyO2T5UijgREdHs3Tp0naXZfny5ZqsRsts6g0PJhRwZmVm+t9OoUGDBg1i4oQJ/sFc+LprgGkvnMczM0NWjh89/rj/YZm6KtTqK10DTLBw4uPjmfDAAyErw4zp01vdIWCknpkuS2RjpzxN3NSFmtM/OGmSzy0UgSo5OZmMDP8nSeo5m6nb2uXERa9jujlVU9phw4eHPP9hQ4f6B6Pj/L9uYIQ1lliNVjN48OCQ53+3hnt67V3QYgBs42dqA3P33SHPe4gGMF2yKQOISu/fNPPpQ2azmZSUlJDnnZ6eHnH+bcpkRsT4PtwtISEBEYbB0MTERL/39VaUodbXdEEwUqLWVvlM0q1bt7BkbTabiY2NNazV6ApGratq+9jEq4qLC99xiYmJiYb1M7qC8bVt/Ds1NoZvi3dDQ0PEYlp96FL/27erq6vD1IpKamr8+w9vlwSjIYALF5ja2lq8Xq9hg0x9mzINQ+uNjY3U1dWFPO/ycm0H1Ok1/K+v868o05TuxIkTIc/7S433VHValKF/r0yDjh47FvK8jx49qs0Xedy6rP7XF4zG4O14GMB8efx4AKll1wIjLNGa0v3lk09Cmq/b7eazvXsDKWnXAqNoPGv/3LlzHAuh1ezes4eKCo2brBSTLisydQUTyOagzZtDd6Ls5g8/1JzW3COtC4JJ1/4JzffWrm31XLJAVV1d7fMorevA6PQNAF3BWAZoP/K5uLiY/3nvvXbn+fvVq6mqqtKcPuqHo7sgmDtHIKzaz0p97bXX2mU1NTU1rF69OqBrrEPGdz0wwhyFLWOy5vRFRUUsW7Ys6PwWL16s3ekDpuQUogeP63pgAGwPBfYhjv944w0+3r494Hw2btrE2pycgK6JmTi7qVemExhdN7XbRj0SkIOVUjJv3jzy8/M1X7Nz1y4WLFgQsDXHPvasLnViNuNVRNNnz3UMZkzEz8kO6JKKigomTprER9u2+U27NieHadOmUV8f2GPGPDgXc0ofXarEaaZWkU3fpNdVsY8+RdRtgS1RamhoYPr06cydO/e6cS8pJYcOHWLatGnMnz8ftzuwbYdKbAIJT6/Qqzo8F4fhEOl5Mg8Yozcc14lDXHruvqBPx0hNTaVfv35IKTlz5gxlZWVBl6XbkneJm5KlV1WcvTBW9DcjOI3UH4zlrgwS5i+j9k+/4sFbJVPvgKE9JT1iodoJxTWCnWch95SgspWz6Ox2O3a73WceP4iDWQMlE2+F9HhJnAXK6uBvpYItp2DfBUHMA5l6QkHAGQCRfkD+C5I/YADdWVXAK7smMSSu7RPFqxvh1QOCtw8LzWO+JgEvjpY8f48kxsdxl3nl8ayYsp+ipMH6gZH8uniceEXxSnYbAcp9l7axPv9en1AAEq3w2wmSP06RmDQMYVnNsOlHkpfH+oYCMPamWj44fD8jruzTrR6k0sRDuThWnOaq+eilgTVH+N2RWdi8DZqvmT1QsvI+/zbz1sOSh27VPp+S4K7k7YIZ9G7QZRFGeY9oDl0bYK7Tz3Qlvzm+MCAozZH8SMlIHxsGHu4nmTMo8EmuRHcFvzqxSI/qyC0YLtzNYFQzawCXHiUZf/ljBlUXBOsoWTKq7Yp/MSP4mcexl3cxpCq/I6tCqpL/bjEkYx8lSoAcPcA8+G375lkm9G3qXV3XfY6HEantK9uk0s0dWRXb7OPEsRZgAMyClUBDR4P5YfXhdl0fbYK7elz/9yE9ZbsnhO9qZ9kCkFcVLG8xLPPdP86PEUXpB+SrSH7TkWC+ib2TckvP4Gzf6UA6HSQ+8Qjd6nsgG5veK2GNxRpbSF7UXoTFioi2BXV/u61jPngoJW/bx4qj32+mmzXssIy61Mh+4B4i6iidccDw8rGitk0wAH0OyT5eLwVAUqTOwi6HKsm41rdc52O+U2GGKJSSyeg96tz55ZUwtzUorYIBKBkn/iohE3BE6i8s8gjJUyVjxWZfoUCb6r1PjpEK/x9p1kKqekUwq2iM+NhfjOZTvfbKdEVhgxCMjtRpO3tf8BUKmSWjxZf+0vqd8784XlzoaeM+AS/pEed0ErmA11Qrw7RA0WQxLawnT/ZWBC8LyTwgOlLf/h28gA0eWHl1sFizggqO0w7KVCGZLyVzBQyI1P91Oo/gf4XKmuJxIqidT+1elJt2UN6G5H5FMlLC7UBfIA7o3gUAVAN1UlIk4DRQICR7iu8Vf2/vjf8BbMdQg7wlVVIAAAAASUVORK5CYII=';
var WV_IMG_PAYWITH = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAWwAAACcCAMAAABspGEmAAABIFBMVEUuJR/l2M3vzXXtyZ+ar9JkW2VRKA0Ruf/GppSeb1OjnJncdCqWrrKrxlfTp49UV5wnJ0+RWTW2mGXQbi3Bk2ls0O3fgi9YtP2+oYb/cAFsTCzWp4eX5GDEpazCeUrj1HS7aDONzfHtyHD/hQDhciS6uc6+k3i9c0TJ9XS7bTuxs1QS9jCOc4m3nI7T9Iiuy1h5im1n8luD1agA/1o3yPBl4aidpQC9mTOwwJ/Aek3/04L///83bv8A/7m/liaivUis2gDHjCbUiSrAlnzc/x4AAAD+/fkHBgT+8tr+6Mz114O3qJnEpo3UqoT417Wrq6zseye9p4/tyKfkuZPIpobNp4TbtZDFpYkA2v+ls68A+v96ud2Qud7z2H0oBQBWV5Ao87UgAAAAYHRSTlP///n+Hf//CVv///Qq//P/////l+oU+A+XGf+jKDHpYH4TniFt/6edKotdC/9oKkX/Fh8IERUi//+7ZQgRCHc7CHeQuxEA//////9Md/n/MP5u//6tzf+QCC4IGRn///8f8v/BAAAfaElEQVR42u2dCXfbOJKAKVGnrShjx44dO87V2XQ63T09MzuzO8feu3KIACTDm5Rk5///iwVIkMRFEmLUE+8+IfFLLFEi+LFYqCoUCsZKv73+7cs3w+Gb1aH1bIb+oX8dmp9wM4cHar8+7Nc5a9wOsv3rw169HN7lsIfPD9x+JdjPn79/X/zvx5fDT58I75fPD7j3D/vH98Oyvfxx9ePv//BmmIv28DBO7gH26ILXG7nauMu1x/Dl758/f/7LyyFRJnefzOe5afLbA8KesG9m734e1b8OC9af7ujAiMX7lw8fPryh8KltMvzbgWIP2KPrs5PLWaWrhzXpEvenu+GQ6m16Iz6Z5l8PFHvARsv5/PSaivb7kibLuvr97tMbqmOGLw8Qe8C+uT4aj+fLG6pDarR3Ct6fhh9+GQ6xEsF6/PfvX7558+bl+wNNPdgXNzez6+VPBPaMZ32XN0HEyRD5ywfM+fm/P3+OFcsdVekHnhqwCenl0p5XsN/fUW1xl9t9d3e8FikcSWybPH/+kqAu78fwIN2dsG9my9PTo6Oj8ePxuIA9LOV3OHz06NFwqIB9V9yHQvjJ/bg70NaBPZpjmcbty5fH4+W1u1r9qbY+HpF2ysp2+d/yHwL99JSKv3kwvLsk+10O+/GXL19+Wi6vZwtTAftOhF3gzsW6kP7c2TnEBDtgX8yWuWxj2I9/OlraYQU75/jo7OwNS5vVKHf0dhS08SHDfzxA7Rgg8fh4NM9F+/F4fmT7ubtCJfv07J+fPn36T1Rvi8hL1qVsHwKw3aYfNkfs5U9fSCMmieM45twksE8J62PcKG1RwGvYj4oDDnqk26kZzZbLnx5/obiPBuZ8XIj28Clm/fnz8XERExFhn54KsD8doHZ7kJj2T8QeyYGPsR04Xjq5Uv43zJr8/a8h5+AUCsW8Mk5r2PlLB3tEx11fHuWwC9xEvJ3csflPwprQfjmUYDunhnH06M+/u7rCyKnXeYC9E2xKm8DGTP/n+LiA/TS3Nzg14lwZ+CH4nWEY49NT8wC7D+yCN4U9fJqrbEx7Jfjtn5wjw/jNeGyQdlTC/tcDVR3YSwY2pv3YcQpb+2mhSI6PRWvbGRu/oc0wrgrYwx//H2Jar6f7HiCXjznYVI98Gr7Jh0j88x9DUbB/UzXjytGAfeFCiP9WLYOum23WD5s09DwPQQ3cmZu57mKz7YSNsF/Dw/4yNim/l1RrH3OwndhgYY+Lg1+2uZDXAW5x/hPH+N/8x7YTz324rN0wcABwzAh2HDii1xYE1+2wb9AZ8di/cK0U7U/m3wo1cvzBZFgzSqSATY42Pyz+1Nwd3GtLagCAIPRGD5T1KHSsW9wsEHRIBCqvDZibFtguTCL7aCzAxr+bhdr+ZP78grT5qVmjNscGB3vukBZcXnoJgup+waLfcrOAb6PNQ2SdIrPsMwjbaYflgZYPm2G7iekMBmAgt+peAcfxfeLE15IJlkf/wLYBPXKQM3fVsG+bGhacB6lL3KCSD45hmq5XKa/ao+pI32uGjZoErnfD6C5UD5rT9pkgeYC02YcRhFTXbaGXJAl5gpmxcKsFex2A2303y3F3hX1rmcn2wcFmuwzsrJDqAD/hpJnOdS3dF3qwo18Btr877Fsr9v5PwHZLNc4NmnqSvfKc/cMOesDGV/PgFAn0GTVyWYzhsB4z49musEfxvnX2LUBpl5jQxp3aRw/Nv8mYAdKE5Q2on0W4K+zU27cesWzY8Uw6Nm0xOzqDKHtopl8l2paTTGXYO0v2ahbsWbRBmHXA9kNEPHUXojBmbrXz4LR2lji5uQuccFG8MkVfI9mrzN6zaPte2gUbuaXohIwWA8mD8yRhEmMPw4+TkqvLwq7VJQsbtbnrex4irYaBjoXtVdoZho56YHWhh3CDpT+artdr/iaSV6QHP91u0wZw09EIfwUfUpri44Wvxd+73ZY+C3avwygKk7IXIxgysENYhtE42NiGPc9w9/GfmbvlYbv2XvUI8NadsJmbj+qzW8GiCkp4oR3k3qidwNfpGmucvPNww0bjSDyOVVn5/cFHuYoerN385nkeXDM3FBUvMoNM5qHEI4cRvNOZF2LYUUgd3AUK7Qr2bWyHSXEcBzuBEF7aAfG5fd8O6fko7PO9ijaw4WoX2G5t6FsB/WgGbR/ryvw1ywkuPWQ6tNEwj1u9wNj0y/I1ZymfPqjeDEpltalfqzqU+dVrN/Q0eQjCJKeZ4TcHtdItghN5B1h3PQqjwCl6j41xECQZG/Vz9+lFOpebbtjM/Rglg+p1al65ic8ahRY2Xmr0xSEzB5QmWfUgbQJADwLBuSTYIf1K/BXlmDKrkSzpLdtWhwFyptJfL37bhKYEyipsQhY26S0rfU5uZZWwt6GzR4cGrnaC/Zp53cxtKWiL4RpQj+EACV9W2z512EjVifrxtagveBHWz5RDbxkMmOhdeoFAfUC6Wii9bYCmnBoxYyBGL0gXq8kDuDeDxGo23zQkOyCwZ7xgUCeIh50ysCO3gt12xz1ffJeJ6ZU2/tpjDbt0W8HGZul5g92W21AM7IEs/Q42WyrYqbcvRdIS9m2ALepsNwTt3mkjbBjUd81rC5dSDV27J5XNnNUnJ0/MNql+HaDt1NWCrTokdplpsU3iW3saHc91YCMmPs9aIzDd1PH6BlunJ2wGHAiJPfZHzi4oXBFYMwvQesVINobNyoV4+zetsEkw3GANnj3ItgVCmK60YFeHwchhQ1HbLo2Wa8guNaKCjfWIxXkCC+4RcvIu1R5L/rVMKGOARqvzUFZwZIQmsEOr43lkV4tlKAZfKdzAt6FevBKbogXt7SxkA2uJ63LiZgE/DhywM2xLBRvWchkQewRyEbhc/zHS7yTn5DQ1bKIssA0EwK0QT3MWEmzcb5/rNkhSbtEp8Y2+Bjc2KJGrGRz2o8SbYdMfhRHD2vK9jHtSQRxij4M7Bne7L+yLhLNg1t5Aip7V7p2VqxUWNpH8DZmurTX90ibuTi5gnBoB2NlJuG6DZC0sp3Y9O+iJG9uhcQIvdCPxfhn1424viGDGipsfocV2tc48Pn6iBVsVn6gj0ZjsVhyIHc/dMnGP/CFNmQGyOC92IVl33YPZRnTXMWsE3a2LGAVpXYqwV6mLEtsf0IwDLchFMoIT4NN2BZG4yQM6b8yPIskoq00v0udtGa3ydWDDDti15Wb5yIVCsBPYM1jLvpPHxDjJLuOAbCBqowhE4ZfzHm1Q3AY7VyYIPykkiSaOl+OJ0dYm42WebGMnCLndcf/OmZoIXjDihvtcxnCmzKipBftWCZtB54Qo8cVpucSrdBgNyTMDpIOm9Eu6QqyV9cvYkWrYxKXbZO4Cq1N7/rGrze0QwZFmAllHBAbEcM2aXoBJQmLuwVfAxr5bNaNlJ5XXDKoge2gLWSLs7UEjcfIAqGE7SVrGnKpRwQrXbfVGXHRmdMKeLJH+lHg7bDwibVkcWPhcRiZ9DWukE/YorCU3qh4WszxhVCtZ6vZwamSqOy2GFBGCdtgX15OP3W2+Q/5BqxoBfh7EZGBzM5JezM9vrnvBZsxoPERb5RRdJe21TqcYp18J29eV7NN7Ddj3Z+4+YFsg9vKxZtEHdqblQfIuOzgqH/EasR2L38nCLucgd5gW04aNrj7qtCs0+mrY2AUoI+wZAzvZqKJIRWykJ2zGaVnW8lwalqYpCmc/NbIz7FFiaMGeXLp9YLNZrH6A7enKOrNUIa2bOjII8uGH0dnVXP4UdcJmXHZQDQ1JJdoDUTMpTD/Wo4/RfmDDuRZrrEdgD9imjX2vvIUhl/WaMSFA21NFBqk14smwXSYq3wRbCiXhcRlJ0XwnWevAtvYEO0XM8GgcDY4M5rejMTtEoh6w/cgrFx8spg3POb7kUt63qHYhC9irGTMTWOibEWJCWE2wt4kj5bi4nineALRqhs0EZmN0sQ/Y7iWjRY7w0RVt48/kN0aP9ILdmLLK6F3sZcymEkYKmzkO2MSQ4bzjRtjYZRfj76N1ZlsNs6gdsP1wNtoHbMbINvLDy9/H+ZmZd8O0B+zGNSrshYM4hHkmjz0QA1HcLAsJa2G/l50KCJpE4FzQI2SM2wg5YaCyZ5UDZB1vB8SnK8IUm6+ADU9rnDne2zEj5izs+2u3B2zUuCCI0SP4eY6x8xHHfLByKs1R4zE29sGtDuwVD7YYCvkwCWNkpArTj5tM88kymqUAG+4Ke36vKdkfT3Vhe+pUhpbE0TwTQIhDgmTVnaFoNaoR1m0iF5LP82acuDPZc0rY3BfkqWnZ18FGDOxcmCu8xoDX2R/nsI9kN+qeLOyYqaEXDVvn8Zphj7jvLx75DTdsMlPWKg+SHcPriXdXpUagLmwGpzEejHlrhLXBT/rAnrXMnsVdE0yF8m29Kc2w18iX8225qV9mZn6qGCAZW70KpGzVsFnJ3hpf6z8WPqRujqJ6dl2yzrxWmQWVVSBPmppdsZGVoKBBNJISednEZSVsKXvE8S5WI1VsBGrBHiWTHWCnu8KuEsvVlpBipn8JJNgSbRBrwWbUgGXSvrOvsSpuyoZY67wPYf7f8baMzmaWldWqzkrWxi7O+n3eFA779UgXdnVqs3VQdT1hMhTEdTyuvk9rj5mixuOUbS81rBEyUNdR7ZGEpQ4i5sdWC2icWj4uPJPPjoPr1Vq1DjKrYXvN9bPd63uJ9OSEtInEWzs6kjn1Itj2wOzGs5m5aTK9GZafLeayy8OigC7WxDZYmIRBdw5cMQTTDzkzxWvcJ116XsCeF9NmJ0+LjzArfCvhO68WjgLYAvuUJz2ZnPzl1RPcXn3/4mRicMAN7SjrLKTTvOGs40gyyevTZTcOdu0zN4yKj0aImzL1wgi/EYUhcl23DkSx8TgV7eLLIqYb5QkiXimmqDwvN6SPXC+JHdo/83qdJ24qLq6+4nUFe3rjutw5ZqwxgkV6/sOTJ5/zdox5z+dXRq9QlFuUZMjOuw8l2dTk+rFzmEdf1wsaS2EuGGK/MQxJijTMcPcvGNitCSz4yzLyXQv+/ubfL3WteNkVF66kGUQowQ0hGh3eFFfncqK3KT5OvEyDzvH+PJ/P381eM8bICWNHn569enL8uW7HT344O2Xuxqk27N1aen7hbkdNo29R4oFMOCdZUQ9klPi3SsX7q7WULKvWbTns6exsQlTyvE6xSVljxJhj2J/Z9uTV2dzoE/fb53XW6jCarYtwFROHDR9e3YFi7frZhEKtQnEbzvK7P3nx9gnP+opV2pNvAXvL5FGH0B1h/R2aWnb8t4Ttnk0qqOWSqIyfWL+fvMCK5JjqkCffY5OEfdtI0m8JG4+GEdacbNSvzHZ/aLA3Se0r3mPFLQVYC3Pk5OTF9z+8wn++nwuo8bvhN1jhn7IRCmDGXNTPeYjFYgwh4vRxcgbJMDmTZtaJ9TeZXOEfQ/Zrzr7FmnPYnMYN4geoRTBs9x3vl09OSdYNfwe6k0e+BewsHDTGV1H6IGFLMjw5TeAime/CWj/ut1/Rbsiat5zkAWpsAluO7t3PQxRe7Qb7W5gjqylUrQO4Bf7DZE1gy9G9+7lt7wb76ts8tlMYmSJuy4nRAy1cZ0wTlXIeHxk7wZ58q2IKGSIRFLZqXezB7eqhwg6VI+Hk426wLy++0QWkrpfYQdWiemn7A4Sdhvcfv74Z777hk5uS8A/+mc1c93z1gJuxSow9wN4h7vf/uE3THgNkH9izB3TRGY3jLv5+GuWP7iyvpIEQbH66DC6W2r9px/1uFi5ti3OVIGyzRX4ECSCrWE03fyi/IVsoRsJRBr0wDO04jvI4dx2lX/8Bf6L4II2KXuBOtJ2L6VPe4WyRjUZKNeZ5YVRUFwns8BJBN1XDhvN9KG3NCfZZEYAuWqAoR3fDHXAt9Xl9HTCfl8r55qNlZZ6QXGSbZshuluwHz+XOXKfNnaaH5B8V65iQ3Lg4P2U5E0rOmqjMT9ld79c0g6wBU8sV90oqCDVaslWIhdnA3Gl0uAPMlL/uJBDSp4rVme7rDfdBQJTe1GRLHivOVSqlgOuzwz0Da5jYjuRZ5WeVcRsrbdE2jCLJT2mCG6FOlG3Ne3zypKyQMAKk0O0S8DGQLXvdoXLBrOUEIfJCNmplRef5jRWSWdWd9rjSJ3xaQObFDXVsLZITupVgr/XScYw66qPAfa81wb4WlosBwRfKLoEQUBK+1eWXiZYZNvlDgezGgtFOFHFhFMvekJIyQCeFSkh6ZYtqkhQAq6Xuio2ylsmDljbmvkimrZdcya/Mp4UoGJZiXTBR9IWkdeZmuUkM2lZYyrDlzqjLUPN9cup1PlnSUcYCmHwSej4tNuumzbO+HYz7BVn5ZFFJcqGw5JYtSJdLL5/dxyTDuGF7tRSwlGELCz7U8/Epv+iKyZDIPKerZIjlhGwaOq1Y2UV7LH2PKNsnWob2OuFD0HwS2rm0mkyofJlFlpxanbOOdioBXsDmEiybspiFYgKgCii6ocYpsQKDIuxRB21DjtIPjF62nydcH6cnt1JaqlCNUXjwnYRGZBbJbuXWLZsuFBG+bquy+9Qd1mKd084E2Hkyw06s+QRt/SBrq55UlHLkpU0c0src4R1ZU8lebUKgflCYR5F/2KrptizUPCU7kWFUqqmF9lj5NbzanvysFdgUn0puPxIYKxLfmXDiiE9Ct2glvjXatW4vhb0S9IjCHhkJtkh0Tu0Q7YJall/NPdfVz2AjbUM91ccrEkMvuXLKXx+7jhArdEdRFMPlXB6p5tiqT5W8EjYUUMq1kQVbxKS3w9vh9taTz3Vi5etG2T5q+BZOtO+v9eJ+Qu8Bs45JVVmM83tgIKT7Uwts5zpiJWx+cYfCHpkKWoTeelXBOew1+qQslKV4Ol0R9mraINtG0xz2oE/cT7DeWEsbqqrvmsxYgAIFmlSlRIhbTa68oQRTCVvMhpDqXt/wvaVVRVO5lAdwSADK85LQlgzCKrmeSxmenU60NbYk2qeacT/BbmUsbWU1EqbmyGvxPrkqr5N86YAU/0XkyuOB1QZbsPsdsTqysGKPPmZiuSOM0048OE1X63PoJbYv9AjYCxl2ClW0jxphH/VZWCP0v7a0p8lAWcnIbbCyaUF0ec0YiEMvT4BONy4KVV5eBVu4wZawC4Dg0VBo5+LYAuKECYNsYCJoGYs+MUIyvIK20az6uCFyopnvJ9h39fqVrbIYJKNHebORPhOybe7YiAknu8h2WmALg6sQHhAWCdK+igMysIUA3xaJRxQ+vrjygF3X26VFeDfSSPQSlYVgVG1pL9QF0+tlQ2igEHnpkcY+2wV/5fJNrGG7fFZVucRSOYqU912MpsVywRXhflDBMCQjXkyQGrTAHnPJlZr7UwplIitL2wsalpjSJ1RY6knr6YiKHtjiovhUNg1r2KIpytsjvBYZFD0R18Sqduk6R7EwGKhgrzZormeLSPaI7qJqflCqIjtugwVXxTR5e4sulxbrILIlSmoBkga0CrYovJw9wtui9L1zwYJxQpXNu4gU2l5ewCRkZrfCvv3YZ1E1PxCWYVJO/gYKPcrHsunCUMH9p5UPxWFCLjFSwb7g7/GAjY/wdj0tizESniWyxcRr/IhM+QmcMJaDhYYiMHeiq7J5pX2iO8HOB6MA1fUcNlMellI+lk3jyqL+VC9bmkWgCbZU/DZrHl1GKgfetkPENc8j65qE2QpfDRuPkfqwx1xyZS+lbdHNCbgr48qLUHs6VNkNQmUGX72NyEaoTcnC5r0s1mPlz1hGFgTvEfhNbSAN84YqVmRoWdki7Ctd2IInUVjaa24dgR2zxi+UlStdmbsWQlNNOfCCo89GboWoNiPawhmp2QR77TKTz6aqFp1ya5faYR9xE+yaKyte85fne0S0R6zA+DYj/FTYhMe9UD5TQcyihvstbFXAhcn5vb4Ye4TX9GWwF/baGswiYQlDFZjrCVu75JwgMpeZwBLYIQunKAyABgrrW5wAvmyw9TeXoEmNiAZNPT3AOaxV7K7fjj757VXB5iR7oA3buNQdIXmLOfdOuIcZREk4EIJVfCy7XAwmwvaaHCuvGXbKlzepitbyhbsq9YL6wQ7UsFNOZ+vDvl9q5/vxHSaboXGDkR8i1vTIO8qPS+WSUpfXxYNEM/zFwhZEuwzG8HM0VRWkKQL9YEMl7O3lfS/Y2nE/Ue8BtE05zRIg1+N+J5WeuY+UQXwBdvMOOZ7fDFsw8SjWTHkL+sK+bYDN12PYAbb+omo+fgfCxYaFgY3lEbfPhp9kCy6WXQVmBTXSArtFssV7X5gd/MDCRGj6wSY7S6lgzz/2GiB3WFTNyxJ+xFxuw9nEJVMC7OVDyMtZOeWwEHV2oxoBLbCFAEKx1wE3IDPmd0+dbap19qwvbP1iirzYWCbiInOO95q3Tizb84TycGXAR4DdFHkU7XEethC2zu0RPi7CVI3qO0AuVLBTPvVvB9j3ofYSZv5S/DCxLUGyuCOckAs11L7LSLSzG9bkbaI22EJENM8f4d0gpmoU6mdnq62RrTf52MuD/Pjxv/UX1nB6BNhRzCmNFVe8kEBk/XfGy1uHeh6koNtF2HwxXDIYbnhFx5QdEDzIAdBqzvVUBXvzzugXG9lpUTVnHVg2y5KUbRPy/pjy+IWcvW4Yrnz1BgxiopkIezXj5tYCtOCTHAZMLFGIjRSlqcleqOVPXqY64luY90uGLdRj0I/67RBkFeVjeWRJs5LcEVwxVjZYJEb9ImUXYEvUj7rzwoRGwr3ARrnFNCM7ge7FejXabrej7Xo9cvF/tpvNTZZldAmJuxht0pUObP3Jgx2CrJIVu2RRFo/sgvWwl0vVdIIinq2sFN0Wzy7DNZztEYd89+xF8yQw3apBepg253S9Dvnn9aoB9qk+7KPesIUckIFs1q1ZTTMwpQkx5ZQsqaStGPJjqwO2MET6EW9kc0aOYG46yrTuNQrzqmykapqNtchaS7JbR8hxf9iNkcq6+GdDRVaLS7aU0gpCschrCqPmOUj1TRvYfvPEpJCOaak2r9tChx0ezaJ8YDfssbbK3qkQxrapam2V/Zc1pPAJyZjy7PqMm10fcYXOm2AL/jyX/gCE/Z+FlH1gS4F8V7APLSfTg21oq+xdBshG56BGuW6YAXY4c17ONhlEjKilLooGtxqweeNwCVqS0hZy3kgmjBHCkhPLbIC9uTR6ZUTtUrS8RUsMahXYcDuExF6kzIjK8vHfhSiMWzOimowMZRZqwzIsckKXzYiSsrBAcq6GvfYmulk6Yj7Pu11qT6h3w+W2m1Xejtzxbc5ayq8NX31CJl5D9WI9FeyLxqLd8sImKYkVOLYHF5vRBTY8vERaQtaQfpaLylWfLNadC85tE6cp7tt6O8QVZspcaZK/G8fKBN4G2M2iHXhTybyRSoEBsjcDWcZtx/KyptJWVc2uzzUT0Ix+q3xbBRdEm47b4aD2+eOaaNsklQz7PHE0BZvffKi+v0VT7aesShmm3/ROXPE70NLYuxYJVQou8NImW7zkNOtIrNOaEdx0xk/qmztVGa47nNJRJMNXD4lUE15nTc3uZTBSVYown/6lsMVBuJAUUsc+7bqwlXrECpRX5cXatOvEIVUqA5r3WC1G6kRNd4ItLtOTcgzEvH86gK5V7rj19bBTRX/42ACXOam7ggkE8gIm1o6U0oY11kH2qO2ncCL5JUSK+T51wfcs2nUd5GalqRuatnhxkQn0WNeBSBXs9c+TzqUeMuv7nUuEKow2IX1MMeqrBQ2GPVb4yjkcimEvWjT13tOhDUwmTqUswz+bd65dNxS1dHYt7ZfKA6AgtzNJ9kHDWWCPtevyl5jy4NaYibLKULfeBjFbgNdQm8Dy0prxoJ21cbl7/TNpABTlVhqzmjexclsFTZh9sGzlBN4osloHbNHXhnb782RhX4cdx9QbTKjqvRi12z5WlHc58XavWSlFP4Cwenwq7gfTMDnQcemWb4v1RtYaCQ/NWqvsXkM5mdLwDsqtclthuz+r1ugZRwPSfmfsrbAfdITgmIhyJEbPUPPCnXNStEhVSWdgJwgKlXRSnfxLcr52EXK9yFfjtoAfeQKThq1TYB76uxd3ATJwE/cIyt82TnuVmssCrkyTYnL82rTYmlDBouPSA0euERVCNz33uBpR1435LIA737JLhM4hsgPHsqRoQWCjTDSFm/apwYqEbE0zx+1kMlEVkarfxsBPZv0KsS/KzWfyKQ3F6pT1NXOAHWZa185MagchrRe6QcwXXZ83fZ49Cp9voaELSeiJLCauSq4R0glSVJtr3BToX05O5t8/KXYBmp/cy6hPXvxANwk6OTlZrHq2cvOZfH+XTcMB5W6/C43Ff1uXLOy1SWk4ssUNXJRc0yyD3d+zdiHTNIswujOUkB1CgyAOYrLsw1OXCWzeNe9tuQkQ2QVoLgh3vuFEtbfHk7erh9TWGzfLXOi62fbvVmg63eaTu/ik7qbxVjbBfsttS3P85AVH+/7qBb9vzfGz1aF1NkOHNZHeFxNWrr9/Ih5woN0X9rOnIsvPbxnTe/JCYv356YF2T9gyy8/HP1Sj5P3JK/n9z28PMHvBVgg2ViSVaBsvjhXvH0S7H+y3n1Ww/zIpR8cfVO8fRLsf7CdKmK+oHrmfPznA/rVhvy1g39+/OMDeK+yneSOaGP/Nf54SW3ti3BuTyYu3x0+pVn/KvH+A3dPOfvbds+++++7ZM/zvs++KH/zqDIVhiG7w2/Td4r1neTuw7Au70SkdjQ7Merf/BS4TdtqSjuEtAAAAAElFTkSuQmCC';
// ── Coming back: the page the member was on is remembered (not the link or QR, those are fetched again) and, when the app is opened
// again while the same order is still open, the pages load and put them back exactly there. Cleared on close, on sending, on expiry.
var WV_RESUME_KEY = 'wv_resume';
function wvForget(){ try { localStorage.removeItem(WV_RESUME_KEY); } catch (_) {} }
function wvSave(){
  try {
    const o = _wv.order; if (!o || (_mp.stage !== 'wpay' && _mp.stage !== 'wres')) return;
    localStorage.setItem(WV_RESUME_KEY, JSON.stringify({ u: STATE.user && STATE.user.uid || '', amount: _wv.amount, depositId: o.depositId, exp: Number(o.expiresAt),
      stage: _mp.stage, tab: _wv.tab, wallet: _wv.wallet, txId: _wv.txId, opened: !!_wv.opened, chId: _wv.ch && _wv.ch.id, at: Date.now() }));
  } catch (_) {}
}
var _wvResuming = false;
window.resumeWavePay = async function(){
  if (_wvResuming || _mp.stage) return;
  let st = null; try { st = JSON.parse(localStorage.getItem(WV_RESUME_KEY) || 'null'); } catch (_) {}
  if (!st || !st.depositId) return;
  const me = STATE.user && STATE.user.uid || '';
  if (!me || (st.u && st.u !== me) || !(Number(st.exp) > Date.now() + 5000) || Date.now() - Number(st.at || 0) > 40 * 60 * 1000) return wvForget();
  _wvResuming = true;
  try {
    _wv = Object.assign(_wv, { amount: Number(st.amount) || 0, channels: [], ch: null, wallet: String(st.wallet || ''), order: null, tab: st.tab === 'qr' ? 'qr' : 'app', opened: !!st.opened, busy: false, txId: String(st.txId || '') });
    _mp.amount = _wv.amount; _mp.order = null;
    history.pushState({ mp: 'wv' }, '', ''); _mp.pushed = 1;
    wvRing();
    const t0 = Date.now();
    const r = await api('/public/pay-channels');
    const wait = 650 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
    if (_mp.stage !== 'wload') return;
    const chs = (r && r.status === 'success' && Array.isArray(r.channels)) ? r.channels.filter(c => c.kind === 'wave') : [];
    if (!chs.length) { window.mpClose(); return; }
    _wv.channels = chs; _wv.ch = chs.find(c => c.id === st.chId) || chs[0];
    wvDots();
    const t1 = Date.now();
    const o = await wvOrder({ resume: true, depositId: st.depositId, wallet: _wv.wallet.length === ((REGION && REGION.localLength) || 10) ? _wv.wallet : undefined });
    const wait2 = 500 - (Date.now() - t1); if (wait2 > 0) await wvWait(wait2);
    if (_mp.stage !== 'wload') return;
    if (!o) { window.mpClose(); return; }
    if (st.stage === 'wres' && (o.payLink || o.qrImage)) { history.pushState({ mp: 'wres' }, '', ''); _mp.pushed++; wvResultPage(true); }
    else wvPayPage(true);
  } finally { _wvResuming = false; }
};
var _wv = { amount: 0, channels: [], ch: null, wallet: '', order: null, tab: 'app', opened: false, busy: false, txId: '', lang: 'fr', toastT: 0 };
var WV_T = {
  fr: {
    closeA: 'Fermer', langA: 'Langue', badLink: 'Lien de paiement non valide',
    loading: 'Chargement', payAmount: 'Montant du paiement', walletPh: 'Veuillez entrer le numéro de portefeuille',
    hint: 'Veuillez saisir correctement votre numéro de portefeuille de paiement à 10 chiffres pour que votre paiement arrive avec précision',
    submit: 'Soumettre', secT: 'Paiement Sécurisé Protégé', secP: 'Vos informations de paiement sont entièrement cryptées. Veuillez vérifier attentivement les détails.',
    toast: 'Veuillez saisir le numéro de portefeuille correct', close: 'CLOSE', proc: 'Traitement en cours...',
    tabApp: 'Ouvrir l\'application', tabQr: 'Scanner le code QR', amount: 'Montant',
    howApp: 'Comment ouvrir l\'application de paiement? Cliquez ici pour voir!', card: 'Cliquez sur le bouton ci-dessous pour ouvrir l\'application de paiement et compléter votre transaction.',
    openPay: 'Ouvrir l\'application pour payer', after: 'Après avoir cliqué, vous serez redirigé vers l\'application de paiement',
    warn: 'Si vous avez terminé le transfert, veuillez cliquer sur le bouton ci-dessous pour obtenir le résultat du paiement dans la plateforme', getRes: 'Obtenir le résultat du paiement',
    howQr: 'Comment scanner? Cliquez ici pour voir', qrInfo: 'Si vous avez terminé le paiement, veuillez remplir le numéro de transaction et cliquer pour vérifier le résultat du paiement',
    txLabel: 'Numéro de transaction', txPh: 'Entrez le numéro de transaction du relevé de transfert de l\'application', txHint: 'Veuillez entrer le numéro de transaction du relevé de transfert de votre application',
    txReq: 'Le numéro de transaction est requis', checkRes: 'Vérifier le résultat du paiement', saveQr: 'Enregistrer le code QR', saveHint: 'Enregistrez le code QR sur votre appareil et scannez-le plus tard',
    qrSaved: 'Code QR enregistré', pillTo: 'ENGLISH',
    qrTitle: 'Comment scanner le code QR ?', qrSteps: ['Ouvrez votre application de paiement Wave', 'Touchez la fonction de scan de code QR', 'Pointez votre caméra vers le code QR ci-dessus', 'Confirmez le montant du paiement et terminez la transaction'], sheetClose: 'FERMER',
    gTitle: 'Guide de configuration du téléphone Android (une seule fois)', gIntro: 'Si l\'application Wave ne s\'ouvre pas directement après avoir cliqué, veuillez suivre ces étapes :',
    g1: 'Appuyez longuement sur l\'icône de l\'application Wave', g1b: '→ Touchez « Infos sur l\'appli » ou « Afficher les infos »', g2: 'Touchez « Ouvrir par défaut » ou « Applications par défaut »',
    g3: 'Touchez « Ajouter un lien » ou « Liens pris en charge »', g3b: 'Ajoutez les domaines suivants dans les liens pris en charge :', g4: 'Retournez sur la page et cliquez de nouveau sur « Ouvrir l\'application »', g4b: 'L\'application Wave s\'ouvrira directement.',
  },
  en: {
    closeA: 'Close', langA: 'Language', badLink: 'Invalid payment link',
    loading: 'Loading', payAmount: 'Payment amount', walletPh: 'Please enter wallet number',
    hint: 'Please enter your 10-digit payment wallet number correctly to help your payment arrive accurately',
    submit: 'Submit', secT: 'Secure Payment Protected', secP: 'Your payment information is fully encrypted. Please confirm payment details carefully.',
    toast: 'Please enter the correct wallet number', close: 'CLOSE', proc: 'Processing...',
    tabApp: 'Open App', tabQr: 'Scan QR Code', amount: 'Amount',
    howApp: 'How to jump app? Click here to view!', card: 'Click the button below to open the payment app and complete your transaction.',
    openPay: 'Open App to Pay', after: 'After clicking, you will be redirected to the payment app',
    warn: 'If you have completed the transfer, please click the button below to get the payment result in the platform', getRes: 'Get Payment Result',
    howQr: 'How to scan? Click here to view', qrInfo: 'If you have completed the payment, please enter the transaction ID and click to check the payment result',
    txLabel: 'Transaction ID', txPh: 'Enter transaction ID from app transfer record', txHint: 'Please enter the transaction ID from your app transfer record',
    txReq: 'Transaction ID is required', checkRes: 'Check Payment Result', saveQr: 'Save QR Code', saveHint: 'Save the QR code to your device and scan it later',
    qrSaved: 'QR code saved', pillTo: 'FRANÇAIS',
    qrTitle: 'How to scan QR code?', qrSteps: ['Open your payment app Wave', 'Tap the scan QR code feature', 'Point your camera at the QR code above', 'Confirm the payment amount and complete the transaction'], sheetClose: 'CLOSE',
    gTitle: 'Android Phone Setup Guide (One-time only)', gIntro: 'If the Wave App does not open directly after clicking, please follow these steps:',
    g1: 'Long press the Wave App icon', g1b: '→ Tap "App info" or "View info"', g2: 'Tap "Open by default" or "Default apps"',
    g3: 'Tap "Add link" or "Supported links"', g3b: 'Add the following domains in Supported links:', g4: 'Return to the page and click "Open App" again', g4b: 'The Wave App will open directly.',
  },
};
function wvt(k){ return (WV_T[_wv.lang] || WV_T.fr)[k]; }
try { const l = localStorage.getItem('wv_lang'); if (l === 'en' || l === 'fr') _wv.lang = l; } catch (_) {}
function wvMoney(n){ return 'FCFA ' + (Number(n) || 0).toLocaleString('en-US'); }
var WV_SVG = {
  x: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M2 2l10 10M12 2 2 12"/></svg>',
  // Traced from the owner's screenshot of the language pill: the blue Americas globe (ring + continents, white sea).
  globe: '<svg width="21.4" height="21.4" viewBox="0 0 100 100" aria-hidden="true"><path fill="#27afdb" fill-rule="evenodd" d="M41.7 0.5 L30.8 3.4 L22.0 8.3 L15.0 13.7 L8.6 21.4 L3.2 30.8 L0.3 42.3 L0.5 57.3 L3.4 69.3 L7.7 77.0 L13.6 84.8 L21.7 91.4 L30.4 96.3 L40.4 99.2 L49.7 100.0 L58.9 99.5 L68.4 96.8 L75.6 93.1 L85.0 85.9 L93.0 75.7 L96.6 68.5 L99.2 59.9 L99.2 40.3 L96.5 31.0 L93.1 24.8 L85.8 14.7 L76.7 7.8 L68.5 3.5 L57.0 0.3Z M11.8 45.7 L14.1 44.9 L16.6 45.4 L21.4 57.2 L34.7 67.9 L38.5 76.5 L43.8 83.5 L43.9 85.9 L42.7 88.0 L40.7 88.3 L35.5 86.9 L29.2 83.9 L22.5 78.8 L17.9 73.6 L12.8 63.9 L10.5 57.5 L10.2 50.0Z M61.2 12.9 L64.5 13.4 L74.1 18.7 L81.0 25.7 L82.3 29.2 L81.5 32.6 L72.8 46.5 L71.6 50.3 L72.2 56.5 L81.9 70.0 L81.8 72.4 L79.7 75.9 L74.3 81.2 L64.9 85.9 L62.9 85.6 L61.8 84.2 L62.0 81.5 L64.4 75.2 L62.9 70.6 L49.5 59.4 L40.4 55.6 L39.0 53.2 L39.5 50.2 L42.5 48.1 L51.3 50.2 L54.5 48.1 L59.1 34.2 L58.3 30.8 L55.0 27.2 L56.1 19.5 L58.8 14.4Z"/></svg>',
  open: '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5.5"/><path d="M15 3h6v6M10 14 21 3"/></svg>',
  qr: '<svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3zM19 14h2v2h-2zM14 19h2v2h-2zM19 19h2v2h-2z" fill="currentColor"/></svg>',
  check: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#fff"/><path d="M6.5 12.4l3.6 3.6 7.3-7.6" fill="none" stroke="#ccc" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  receipt: '<svg width="19" height="21" viewBox="5 2 14 20" preserveAspectRatio="none" fill="#666" aria-hidden="true"><path d="M5 2h14v20l-2.3-1.6L14.4 22 12 20.4 9.6 22l-2.3-1.6L5 22V2zm3 5v2h8V7H8zm0 4v2h8v-2H8zm0 4v2h8v-2H8z"/></svg>',
  download: '<svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 10.5l5 5 5-5M4 20h16"/></svg>',
  ok: '<svg width="25" height="25" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="#4caf50"/><path d="M6.8 12.4l3.5 3.5 7-7.4" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  shield: '<svg width="19.8" height="19.8" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5 4.5 5.6v5.6c0 4.6 3.1 8.4 7.5 10.3 4.4-1.9 7.5-5.7 7.5-10.3V5.6L12 2.5z" fill="#fff" fill-opacity=".92"/><path d="M12 4.5 6.4 6.9v4.5c0 3.6 2.3 6.6 5.6 8.2 3.3-1.6 5.6-4.6 5.6-8.2V6.9L12 4.5z" fill="#2f7fe0"/><path d="M8.8 11.9l2.2 2.2 4.1-4.3" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  lock: '<svg width="16.4" height="16.4" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7.5a5 5 0 0 1 10 0V10" fill="none" stroke="#e0a23a" stroke-width="2.2"/><rect x="4.5" y="10" width="15" height="11" rx="2.2" fill="#f7c948"/><circle cx="12" cy="15.3" r="1.7" fill="#a86f12"/></svg>',
  warn: '<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 1.8 20.5h20.4L12 3z" fill="#fff"/><path d="M12 9.4v5.2M12 16.6v1.7" stroke="#f98a00" stroke-width="2.3" stroke-linecap="round"/></svg>',
};
// The Wave payment pages carry their OWN French / English texts (WV_T, with the pill from the owner's screenshot). When the member picks English there, the app's
// French translator must leave the page alone (it would turn the English back into French); in French the page is the app's language anyway.
function wvKeepOwnLanguage(el){ if (!el) return; if (_wv.lang === 'en') el.setAttribute('data-no-i18n', ''); else el.removeAttribute('data-no-i18n'); }
function wvRoot(){ return mpRoot(); }
function wvMode(cls){ const el = wvRoot(); el.className = 'show wv ' + (cls || ''); wvKeepOwnLanguage(el); document.body.classList.add('mp-open'); wvFit(); return el; }
// Sizes follow the phone: the pages are drawn for a 411 px wide screen and scaled to the real width, so a 360 px phone and a 430 px phone
// show the same page in the same proportions (owner: "font sizes vary per phone ... check yours and see do they use phone sizes").
function wvFit(){
  const el = $('mpFlow'); if (!el) return;
  const k = Math.max(.75, Math.min(1.5, (window.innerWidth || 411) / 411));
  el.style.zoom = Math.abs(k - 1) < .01 ? '' : String(k);
}
window.addEventListener('resize', wvFit);
function wvCloseBtn(){ return '<button type="button" class="wv-x" aria-label="' + wvt('closeA') + '" onclick="mpClose()">' + WV_SVG.x + '</button>'; }
function wvPill(){ return '<button type="button" class="wv-lang wv-rip" onclick="wvLang()" aria-label="' + wvt('langA') + '">' + WV_SVG.globe + '<span>' + wvt('pillTo') + '</span></button>'; }
// ── loaders: a grey veil with the ring and its word, then three dots; the veil fades away when the page is ready ──
function wvRing(){
  _mp.stage = 'wload';
  wvMode('').innerHTML = wvCloseBtn() + '<div class="wv-veil"><div class="wv-ring"></div><div class="wv-ringtxt">' + wvt('loading') + '</div></div>';
}
function wvDots(){
  const el = wvRoot();
  const v = el.querySelector('.wv-veil');
  if (v) v.insertAdjacentHTML('afterbegin', '<div class="wv-dots"><i></i><i></i><i></i></div>');
  else el.insertAdjacentHTML('beforeend', '<div class="wv-veil"><div class="wv-dots"><i></i><i></i><i></i></div></div>');
}
function wvVeilOut(){
  const v = wvRoot().querySelector('.wv-veil'); if (!v) return;
  v.classList.add('out'); setTimeout(() => { if (v.parentNode) v.remove(); }, 380);
}
// ── processing card: the page goes dark, the card grows in; both fade out when the next page is up ──
function wvProc(on){
  const el = wvRoot();
  if (!on) {
    el.querySelectorAll('.wv-proc,.wv-pveil').forEach(n => { n.classList.add('out'); setTimeout(() => { if (n.parentNode) n.remove(); }, 300); });
    return;
  }
  el.querySelectorAll('.wv-proc,.wv-pveil').forEach(n => n.remove());
  el.insertAdjacentHTML('beforeend', '<div class="wv-pveil"></div><div class="wv-proc" role="status"><div class="wv-pring"><svg width="56" height="56" viewBox="0 0 56 56" fill="none" stroke-width="4.3" aria-hidden="true"><path d="M7 30a21 21 0 0 0 21 21" stroke="#ff8000"/><path d="M36 8.3A21 21 0 0 0 11.6 19" stroke="#ee9b59"/><path d="M45.6 20.5a21 21 0 0 1 2.3 14" stroke="#00a550"/></svg></div><b>' + wvt('proc') + '</b><div class="wv-pdots"><i></i><i></i><i></i></div></div>');
}
// ── a warning bar over the wallet box: fades in, waits, then slides up off the top ──
function wvToast(msg){
  clearTimeout(_wv.toastT);
  const el = wvRoot();
  el.querySelectorAll('.wv-toast').forEach(n => n.remove());
  el.insertAdjacentHTML('beforeend', '<div class="wv-toast" role="alert"><span class="wv-ti">' + WV_SVG.warn + '</span><span class="wv-tt">' + msg + '</span><button type="button" class="wv-tc wv-rip" onclick="wvToastOut()">' + wvt('close') + '</button></div>');
  _wv.toastT = setTimeout(wvToastOut, 2000);
}
window.wvToastOut = function(){
  clearTimeout(_wv.toastT);
  const n = wvRoot().querySelector('.wv-toast'); if (!n || n.classList.contains('out')) return;
  n.classList.add('out'); setTimeout(() => { if (n.parentNode) n.remove(); }, 420);
};
// material-style ripple on every button marked wv-rip
document.addEventListener('pointerdown', function(ev){
  const b = ev.target && ev.target.closest ? ev.target.closest('.wv-rip') : null;
  if (!b || b.classList.contains('off')) return;
  const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2;
  const s = document.createElement('span'); s.className = 'wv-rp';
  s.style.cssText = 'width:' + d + 'px;height:' + d + 'px;left:' + (ev.clientX - r.left - d / 2) + 'px;top:' + (ev.clientY - r.top - d / 2) + 'px';
  b.appendChild(s); setTimeout(() => { if (s.parentNode) s.remove(); }, 650);
}, true);
function wvWait(ms){ return new Promise(r => setTimeout(r, ms)); }
// The first call: ring, then dots, then the pay page. The order is opened (30 minute clock) while the dots show.
window.openWavePayFlow = async function(amount){
  _wv = Object.assign(_wv, { amount: Number(amount) || 0, channels: [], ch: null, wallet: '', order: null, tab: 'app', opened: false, busy: false, txId: '' });
  _mp.amount = _wv.amount; _mp.order = null;
  history.pushState({ mp: 'wv' }, '', ''); _mp.pushed = 1;
  wvRing();
  const t0 = Date.now();
  const r = await api('/public/pay-channels');
  const wait = 650 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  if (_mp.stage !== 'wload') return;
  const chs = (r && r.status === 'success' && Array.isArray(r.channels)) ? r.channels.filter(c => c.kind === 'wave') : [];
  if (!chs.length) { window.mpClose(); return notify('Les recharges ne sont pas disponibles pour le moment.'); }
  _wv.channels = chs; _wv.ch = chs[0];
  wvDots();
  const t1 = Date.now();
  const o = await wvOrder();
  const wait2 = 500 - (Date.now() - t1); if (wait2 > 0) await wvWait(wait2);
  if (_mp.stage !== 'wload') return;
  if (!o) { window.mpClose(); return; }
  wvPayPage(true);
};
// Creates (or re-points) the one open order. Returns the server answer, or null after showing why not.
async function wvOrder(extra){
  const body = Object.assign({ amount: _wv.amount, channelId: _wv.ch.id, depositId: _wv.order ? _wv.order.depositId : undefined }, extra || {});
  const r = await post('/deposit/manual/order', body);
  if (!r || r.stale) return null;
  if (r.status !== 'success') { mpToast(r.message || 'Could not start recharge'); return null; }
  _wv.order = r; _mp.order = r;
  return r;
}
function wvPayPage(fromLoader){
  _mp.stage = 'wpay'; mpStopTimer();
  const o = _wv.order; if (!o) return window.mpClose();
  const keep = fromLoader ? wvRoot().querySelector('.wv-veil') : null;
  const el = wvMode('');
  const rows = _wv.channels.map((c, i) => '<button type="button" class="wv-row wv-rip' + (c.id === _wv.ch.id ? ' on' : '') + '" onclick="wvSelect(' + i + ')" data-no-i18n>' + esc(c.name) + '<span class="wv-chk"><svg width="13.2" height="14.3" viewBox="0 0 92.5 100" fill="#ee9b59" aria-hidden="true"><path d="M90.5 1.5 L82.8 1.7 L77.9 0.0 L68.9 6.7 L56.2 19.9 L27.1 59.7 L24.9 60.2 L19.7 55.0 L14.4 54.0 L8.7 54.7 L1.2 59.5 L0.0 63.2 L1.0 73.4 L8.2 92.0 L12.9 98.0 L17.7 100.0 L23.4 99.8 L27.9 97.5 L33.8 91.0 L46.8 69.4 L63.4 45.8 L90.0 13.9 L92.5 8.7 L92.3 3.7Z"/></svg></span></button>').join('');
  const has = _wv.wallet ? ' has' : '';
  el.innerHTML = wvCloseBtn() + '<div class="wv-card' + (fromLoader ? ' wv-in' : '') + '"><div class="wv-head"><div class="wv-timer" id="wvTimer">30:00</div>' + wvPill() + '</div>'
    + '<div class="wv-amt"><span>' + wvt('payAmount') + '</span><b data-no-i18n>' + esc(wvMoney(_wv.amount)) + '</b></div>'
    + '<img class="wv-logo" alt="" src="' + esc(_wv.ch.logo || WV_IMG_ICON) + '">'
    + '<div class="wv-rows">' + rows + '</div>'
    + '<div class="wv-field' + has + '" id="wvField"><span class="wv-cc" data-no-i18n>+' + esc((REGION && REGION.dialCode) || '225') + '</span><div class="wv-fin"><label for="wvWallet">' + wvt('walletPh') + '</label><input id="wvWallet" type="tel" inputmode="numeric" autocomplete="off" value="' + esc(_wv.wallet) + '" oninput="wvWalletIn(this)" onfocus="wvFocus(1)" onblur="wvFocus(0)"></div></div>'
    + '<p class="wv-hint">' + wvt('hint') + '</p>'
    + '<button type="button" class="wv-go wv-rip" onclick="wvSubmit()">' + wvt('submit') + '</button>'
    + '<div class="wv-sec"><span class="wv-shield">' + WV_SVG.shield + '</span><b>' + WV_SVG.lock + wvt('secT') + '</b><p>' + wvt('secP') + '</p></div></div>';
  if (keep) { el.appendChild(keep); wvVeilOut(); }
  mpTickWv(); _mp.timer = setInterval(mpTickWv, 1000);
  wvSave();
}
function mpTickWv(){
  const o = _wv.order; if (!o || (_mp.stage !== 'wpay' && _mp.stage !== 'wres')) return mpStopTimer();
  const left = Math.max(0, Math.floor((Number(o.expiresAt) - Date.now()) / 1000));
  const e = $('wvTimer'); if (e) e.textContent = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
  if (left <= 0) { mpStopTimer(); mpToast('This order has expired. Please start again.'); setTimeout(() => window.mpClose(), 900); }
}
// English <-> French: the page text dips and comes back in the other language; what was typed stays.
window.wvLang = function(){
  _wv.lang = _wv.lang === 'fr' ? 'en' : 'fr';
  wvKeepOwnLanguage(wvRoot());
  try { localStorage.setItem('wv_lang', _wv.lang); } catch (_) {}
  const box = wvRoot().querySelector('.wv-card,.wv-pg');
  if (box) box.classList.add('wv-dip');
  setTimeout(() => {
    wvSheetClose(true);
    if (_mp.stage === 'wpay') { const t = wvRoot().querySelector('.wv-toast'); wvPayPage(false); if (t) wvToastOut(); const b2 = wvRoot().querySelector('.wv-card'); if (b2) b2.classList.add('wv-in2'); }
    else if (_mp.stage === 'wres') { wvResultPage(false); const b2 = wvRoot().querySelector('.wv-pg'); if (b2) b2.classList.add('wv-in2'); }
  }, 130);
};
window.wvSelect = async function(i){
  const c = _wv.channels[i]; if (!c || c.id === _wv.ch.id || _wv.busy) return;
  _wv.ch = c; _wv.busy = true;
  await wvOrder(); _wv.busy = false;
  wvPayPage(false);
};
window.wvWalletIn = function(inp){
  const d = String(inp.value).replace(/\D/g, '').slice(0, 10);
  if (inp.value !== d) inp.value = d;
  _wv.wallet = d; wvSave();
  const f = $('wvField'); if (f) { f.classList.toggle('has', !!d); f.classList.remove('err'); }
};
window.wvFocus = function(on){
  const f = $('wvField'); if (!f) return;
  f.classList.toggle('f', !!on);
};
window.wvSubmit = async function(){
  if (_wv.busy) return;
  const need = (REGION && REGION.localLength) || 10;
  if (_wv.wallet.length !== need) { wvToast(wvt('toast')); return; }
  _wv.busy = true; wvProc(true);
  const t0 = Date.now();
  const o = await wvOrder({ wallet: _wv.wallet });
  const wait = 1500 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  _wv.busy = false;
  if (!o || (_mp.stage !== 'wpay')) { wvProc(false); return; }
  _wv.tab = 'app'; _wv.opened = false;
  history.pushState({ mp: 'wres' }, '', ''); _mp.pushed++;
  wvResultPage(true);
  wvProc(false);
};
// Defence in depth (the server checks too): the link is opened only if it is https on wave.com, and the QR is shown only if it is a PNG/JPEG picture.
function wvSafeLink(v){
  try {
    const u = new URL(String(v || '')), h = u.hostname.toLowerCase();
    if (u.protocol !== 'https:' || u.username || u.password || u.port || !(h === 'wave.com' || h.endsWith('.wave.com'))) return '';
    return u.toString();
  } catch (_) { return ''; }
}
function wvSafeQr(v){ return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+\/]+={0,2}$/.test(String(v || '')) ? String(v) : ''; }
function wvTabsHtml(){
  // Both ways to pay need something from the admin (a link, a QR picture). With only one of them there is nothing to choose between.
  const o = _wv.order; if (!(o && wvSafeQr(o.qrImage) && wvSafeLink(o.payLink))) return '';
  return '<div class="wv-tabs" id="wvTabs"><button type="button" class="wv-tab' + (_wv.tab === 'app' ? ' on' : '') + '" onclick="wvTab(\'app\')">' + WV_SVG.open + '<span>' + wvt('tabApp') + '</span></button>'
    + '<button type="button" class="wv-tab' + (_wv.tab === 'qr' ? ' on' : '') + '" onclick="wvTab(\'qr\')">' + WV_SVG.qr + '<span>' + wvt('tabQr') + '</span></button></div>';
}
function wvBodyHtml(){
  const o = _wv.order;
  if (_wv.tab === 'app') {
    return '<div class="wv-info" onclick="wvSheet(\'app\')"><span class="wv-i">i</span><span>' + wvt('howApp') + '</span></div>'
      + '<div class="wv-oc"><img alt="" src="' + WV_IMG_PAYWITH + '"><p>' + wvt('card') + '</p></div>'
      + '<button type="button" class="wv-pay wv-rip" onclick="wvOpenApp()">' + WV_SVG.open + '<span>' + wvt('openPay') + '</span></button>'
      + '<p class="wv-after">' + wvt('after') + '</p>'
      + '<div class="wv-warn"><span class="wv-i">i</span><span>' + wvt('warn') + '</span></div>'
      + '<button type="button" class="wv-res wv-rip' + (_wv.opened ? ' on' : ' off') + '" id="wvRes" onclick="wvGetResult()">' + WV_SVG.check + '<span>' + wvt('getRes') + '</span></button>';
  }
  const tx = _wv.txId;
  return '<div class="wv-info" onclick="wvSheet(\'qr\')"><span class="wv-i">i</span><span>' + wvt('howQr') + '</span></div>'
    + '<img class="wv-qr" alt="" src="' + esc(wvSafeQr(o.qrImage)) + '">'
    + '<div class="wv-info wv-info2" style="cursor:default"><span class="wv-i">i</span><span>' + wvt('qrInfo') + '</span></div>'
    + '<div class="wv-tx' + (tx ? ' has' : '') + '" id="wvTx">' + WV_SVG.receipt + '<div class="wv-fin"><label for="wvTxIn">' + wvt('txLabel') + '</label><input id="wvTxIn" type="text" autocomplete="off" maxlength="60" value="' + esc(tx) + '" oninput="wvTxIn(this)" onfocus="wvTxFocus(1)" onblur="wvTxFocus(0)"></div><span class="wv-bang">!</span></div>'
    + '<div id="wvTxMsg">' + wvTxHint() + '</div>'
    + '<button type="button" class="wv-res wv-rip' + (tx.trim() ? ' on' : ' off') + '" id="wvRes" onclick="wvCheckTx()">' + WV_SVG.check + '<span>' + wvt('checkRes') + '</span></button>'
    + '<button type="button" class="wv-save wv-rip" onclick="wvSaveQr()">' + WV_SVG.download + '<span>' + wvt('saveQr') + '</span></button>'
    + '<p class="wv-savet">' + wvt('saveHint') + '</p>';
}
function wvTxHint(){ return '<div class="wv-txh"><span class="wv-i">i</span><span>' + wvt('txHint') + '</span></div>'; }
function wvAmtHtml(){ return '<div class="wv-ar"><span>' + wvt('amount') + '</span><b data-no-i18n>' + esc(String(Math.round(_wv.amount))) + '<small>FCFA</small></b></div>'; }
function wvResultPage(enter){
  _mp.stage = 'wres';
  const o = _wv.order; if (!o) return window.mpClose();
  const hasQr = !!wvSafeQr(o.qrImage), hasLink = !!wvSafeLink(o.payLink);
  if (_wv.tab === 'qr' && !hasQr) _wv.tab = 'app';
  if (_wv.tab === 'app' && !hasLink && hasQr) _wv.tab = 'qr';
  const el = wvMode('wvg');
  wvSave();
  el.innerHTML = wvCloseBtn() + '<div class="wv-pg' + (enter ? ' wv-in' : '') + '"><div class="wv-lrow">' + wvPill() + '</div>' + wvTabsHtml() + wvAmtHtml() + '<div class="wv-body" id="wvBody">' + wvBodyHtml() + '</div></div>';
}
// A tab: the buttons change at once, the part below the amount fades out, is replaced and fades back in.
window.wvTab = function(t){
  if (_wv.tab === t || _wv.busy) return;
  _wv.tab = t; wvSave();
  const tabs = $('wvTabs'), body = $('wvBody');
  if (!tabs || !body) return wvResultPage(false);
  tabs.outerHTML = wvTabsHtml();
  const nt = $('wvTabs'); if (nt) { nt.classList.add('wv-tp'); setTimeout(() => nt.classList.remove('wv-tp'), 320); }
  body.classList.add('wv-fo');
  setTimeout(() => { const b = $('wvBody'); if (!b) return; b.innerHTML = wvBodyHtml(); b.classList.remove('wv-fo'); b.classList.add('wv-fi'); setTimeout(() => b.classList.remove('wv-fi'), 340); }, 140);
};
window.wvOpenApp = function(){
  const o = _wv.order; if (!o || !o.payLink) return;
  const safe = wvSafeLink(o.payLink); if (!safe) return mpToast(wvt('badLink'));
  _wv.opened = true; wvSave();
  const b = $('wvRes'); if (b) { b.classList.add('on'); b.classList.remove('off'); }
  // Wave's own payment page asks for the amount; hand it over so the member only has to press Pay (an amount already in the link is kept).
  let url = safe;
  try { const u = new URL(safe); if (!u.searchParams.has('amount') && Number(_wv.amount) > 0) u.searchParams.set('amount', String(Math.round(Number(_wv.amount)))); url = u.toString(); } catch (_) {}
  try { window.open(url, '_blank', 'noopener,noreferrer'); } catch (_) { try { location.href = url; } catch (__) {} }
};
window.wvTxIn = function(inp){
  const had = !!_wv.txId;
  _wv.txId = String(inp.value).replace(/[^\w\-]/g, '').slice(0, 60); wvSave();
  if (inp.value !== _wv.txId) inp.value = _wv.txId;
  const f = $('wvTx'); if (f) { f.classList.toggle('has', !!_wv.txId); f.classList.remove('err'); }
  // Rubbing the whole ID out turns the box red at once, shows the "required" line and shakes the word sideways.
  if (had && !_wv.txId) wvTxEmpty();
  else { const m0 = $('wvTxMsg'); if (m0 && m0.querySelector('.wv-txe')) m0.innerHTML = wvTxHint(); }
  const b = $('wvRes'); if (b) { const on = !!_wv.txId.trim(); b.classList.toggle('on', on); b.classList.toggle('off', !on); }
  const m = $('wvTxMsg'); if (m && !m.firstChild) m.innerHTML = wvTxHint();
};
window.wvTxFocus = function(on){
  const f = $('wvTx'); if (f) f.classList.toggle('f', !!on);
  const i = $('wvTxIn'); if (i) i.placeholder = on ? wvt('txPh') : '';
};
window.wvSaveQr = function(){
  const o = _wv.order; const qr = o && wvSafeQr(o.qrImage); if (!qr) return;
  const a = document.createElement('a'); a.href = qr; a.download = 'wave-qr.png';
  document.body.appendChild(a); a.click(); a.remove();
  mpToast(wvt('qrSaved'));
};
async function wvSend(body){
  if (_wv.busy) return;
  _wv.busy = true; wvProc(true);
  const t0 = Date.now();
  const r = await post('/deposit/manual/submit', Object.assign({ depositId: _wv.order.depositId }, body));
  const wait = 1500 - (Date.now() - t0); if (wait > 0) await wvWait(wait);
  _wv.busy = false; wvProc(false);
  if (!r || r.stale) return;
  if (r.status !== 'success') return mpToast(r.message || 'Could not submit your recharge. Please try again.');
  refreshTransactionsCache().catch(() => {});
  window.mpClose();
  notify(r.message || 'Submitted. Our team is checking your payment.');
}
window.wvGetResult = function(){
  if (!_wv.opened) return;
  wvSend({ wallet: _wv.wallet });
};
function wvTxEmpty(){
  const f = $('wvTx'); if (f) { f.classList.add('err'); f.classList.remove('shk'); void f.offsetWidth; f.classList.add('shk'); }
  const m = $('wvTxMsg'); if (m) m.innerHTML = '<div class="wv-txe">' + wvt('txReq') + '</div>';
}
window.wvCheckTx = function(){
  const id = _wv.txId.trim();
  if (!id) { wvTxEmpty(); return; }
  wvSend({ txId: id, wallet: _wv.wallet });
};
// ── bottom sheets: slide up over a darkening page ──
window.wvSheet = function(kind){
  wvSheetClose(true);
  let inner;
  if (kind === 'qr') {
    inner = '<h3>' + wvt('qrTitle') + '</h3><div class="wv-sl">' + wvt('qrSteps').map(s => '<div>' + WV_SVG.ok + '<span>' + s + '</span></div>').join('') + '</div>';
  } else {
    inner = '<h3 class="wv-gt">' + wvt('gTitle') + '</h3><p class="wv-gi">' + wvt('gIntro') + '</p><div class="wv-gb">'
      + '<div class="wv-gs"><i>1</i><div><b>' + wvt('g1') + '</b><em>' + wvt('g1b') + '</em></div></div>'
      + '<div class="wv-gs"><i>2</i><div><b>' + wvt('g2') + '</b></div></div>'
      + '<div class="wv-gs"><i>3</i><div><b>' + wvt('g3') + '</b><span>' + wvt('g3b') + '</span><u><s>pay.wave.com</s><s>www.wave.com</s><s>*.confirm.wave.com</s><s>promo.wave.com</s></u></div></div>'
      + '<div class="wv-gs"><i>4</i><div><b>' + wvt('g4') + '</b><span>' + wvt('g4b') + '</span></div></div></div>';
  }
  wvRoot().insertAdjacentHTML('beforeend', '<div class="wv-sbg" id="wvSbg" onclick="wvSheetClose()"></div><div class="wv-sheet' + (kind === 'qr' ? '' : ' wv-big') + '" id="wvSheet">' + inner + '<div class="wv-sf"><button type="button" class="wv-sc wv-rip" onclick="wvSheetClose()">' + wvt('sheetClose') + '</button></div></div>');
};
window.wvSheetClose = function(now){
  ['wvSbg', 'wvSheet'].forEach(id => {
    const e = $(id); if (!e) return;
    if (now === true) return e.remove();
    e.classList.add('out'); setTimeout(() => { if (e.parentNode) e.remove(); }, 320);
  });
};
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
//   * later checks are 2.5s apart, which is the cadence PesaJet's own SDK
//     uses in pollUntilComplete.
//
// The 60-second budget is unchanged -- 24 ticks at the new spacing is the same
// wall-clock window, so nothing gives up on a payment any sooner than before.
var DEP_POLL_FIRST_MS = 1200;
var DEP_POLL_EVERY_MS = 1500;
async function pollDepositStatus(depositId){
  _depActiveDepositId = depositId;
  _depPollDone = false;
  // Ticks are 1.5 s apart MEASURED FROM THE START OF EACH TICK (a slow answer no longer pushes the next check further away), and the
  // budget is 70 s of the wall clock, not 24 ticks however long each took.
  const began = Date.now();
  let tickAt = began + DEP_POLL_FIRST_MS;
  for (let i = 0; Date.now() - began < 70000; i++) {
    await new Promise(r => setTimeout(r, Math.max(0, tickAt - Date.now())));
    tickAt = Math.max(Date.now(), tickAt) + DEP_POLL_EVERY_MS;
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
    // Goes through the same single-flight the Verify button uses, so a tap
    // landing mid-tick joins THIS request instead of starting a second one.
    if (await applyDepositStatusResult(await depositStatusCheck(depositId))) return;
  }
  // Ending the loop is the autopoll giving up on its own ~60s budget, not the
  // payment being over -- _depPollDone stays false on purpose so Verify keeps
  // working on this deposit afterwards.
  if (!_depPollDone) setDepositStatusUnknown();
}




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
  // A member the owner made unrestricted by withdrawal time sees no hours and is not blocked (the server skips them too).
  if (STATE.account && STATE.account.withdrawAnytime) return { enabled: false, open: true, from: '', to: '' };
  const from = witMinutes(s && s.withdrawOpenFrom), to = witMinutes(s && s.withdrawOpenTo);
  if (!(s && s.withdrawWindowEnabled) || from == null || to == null || from === to)
    return { enabled: false, open: true, from: '', to: '' };
  const d = new Date(Date.now() + tzOffMs());   // the region's clock, as the server judges it
  const now = d.getUTCHours() * 60 + d.getUTCMinutes();
  // The window may WRAP past midnight -- 18:00 to 17:00 is his own example.
  const open = from < to ? (now >= from && now < to) : (now >= from || now < to);
  return { enabled: true, open, from: witClock(s.withdrawOpenFrom), to: witClock(s.withdrawOpenTo) };
}




// Closes the wallet switcher the same way the provider picker's own
// document-level listener does -- tapping anywhere outside it.
document.addEventListener('click', function(e){
  const box = document.getElementById('witWalletPick');
  if (box && box.classList.contains('open') && !box.contains(e.target)) box.classList.remove('open');
});

// The country's withdrawal fee table (rows of smallest amount, biggest amount, fee), or null when it charges a percentage.
function feeTable(s){
  const b = s && s.withdrawFeeBands; if (!Array.isArray(b) || !b.length) return null;
  const t = b.map(x => ({ min: Number(x && x.min), max: Number(x && x.max), fee: Number(x && x.fee) }));
  return t.every(x => Number.isFinite(x.min) && Number.isFinite(x.max) && Number.isFinite(x.fee)) ? t : null;
}
function withdrawalFeePct(s){
  const value = Number(s && s.withdrawFeePct);
  return s && s.withdrawFeePct != null && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 15;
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









// ── PWA: install prompt + service worker auto-update ──
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  window._installPrompt = e;
});
window.addEventListener('appinstalled', () => { window._installPrompt = null; });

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

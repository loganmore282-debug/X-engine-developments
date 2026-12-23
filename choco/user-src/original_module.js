// Choco backend, on the same Hostinger VPS as this frontend (pm2, port 3000
// behind nginx). api./app. are still different subdomains -- different
// browser origins -- so this host must stay in server.js's CORS allowlist.
var API_BASE = 'https://api.choco.example.com';

function copyBubble(){ return `<div style="width:30px;height:30px;border-radius:50%;background:rgba(255,255,255,.18);display:flex;align-items:center;justify-content:center;flex-shrink:0;">${ICONS.copy}</div>`; }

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
    const [s, p, b] = await Promise.all([api('/public/settings'), api('/public/products'), api('/public/banner')]);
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
  if (!d) return null;
  if (typed.trim().charAt(0) === '+' || d.length > 10) {
    if (d.indexOf('256') === 0) return 'ug';
    if (d.indexOf('225') === 0) return 'ci';
  }
  if (d.charAt(0) === '7') return 'ug';
  if (d.charAt(0) === '0' && (d.charAt(1) === '1' || d.charAt(1) === '5')) return 'ci';
  return null;
}
// Small inline flags (no emoji): Uganda's six stripes, Côte d'Ivoire's orange / white / green.
function flagSvg(key){
  if (key === 'ug') return '<svg class="flag" width="22" height="15" viewBox="0 0 22 15" aria-hidden="true"><rect width="22" height="2.5" fill="#000"/><rect y="2.5" width="22" height="2.5" fill="#fcdc04"/><rect y="5" width="22" height="2.5" fill="#d90000"/><rect y="7.5" width="22" height="2.5" fill="#000"/><rect y="10" width="22" height="2.5" fill="#fcdc04"/><rect y="12.5" width="22" height="2.5" fill="#d90000"/></svg>';
  return '<svg class="flag" width="22" height="15" viewBox="0 0 22 15" aria-hidden="true"><rect width="7.34" height="15" fill="#f77f00"/><rect x="7.33" width="7.34" height="15" fill="#fff"/><rect x="14.66" width="7.34" height="15" fill="#009e60"/></svg>';
}
function closeCountryPicker(){ const el = document.getElementById('countryPicker'); if (el) el.remove(); }
window.openCountryPicker = function(anchor){
  closeCountryPicker();
  const box = document.createElement('div');
  box.id = 'countryPicker'; box.setAttribute('role', 'listbox'); box.setAttribute('data-no-i18n', '');
  box.style.cssText = 'position:fixed;z-index:99999;left:0;right:0;bottom:0;background:#fff;color:#111;border-radius:16px 16px 0 0;padding:14px 16px 22px;box-shadow:0 -8px 30px rgba(0,0,0,.35);';
  box.innerHTML = '<div style="font-weight:700;margin:0 0 8px;">' + esc(REGION.defaultLang === 'fr' ? 'Choisissez votre pays' : 'Choose your country') + '</div>' +
    REGION_KEYS.map(k => { const r = REGION_TABLE[k]; return '<button type="button" role="option" data-country="' + k + '" aria-selected="' + (k === REGION.key) + '" style="display:flex;align-items:center;gap:12px;width:100%;padding:12px 6px;border:0;border-bottom:1px solid #eee;background:none;font-size:16px;text-align:left;color:#111;' + (k === REGION.key ? 'font-weight:700;' : '') + '">' + flagSvg(k) + '<span style="flex:1">' + esc(r.name) + '</span><span>+' + esc(r.dialCode) + '</span></button>'; }).join('');
  document.body.appendChild(box);
  box.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('[data-country]');
    if (!b) return;
    setRegion(b.getAttribute('data-country'));
    closeCountryPicker();
  });
  setTimeout(() => document.addEventListener('click', function off(ev){ if (!ev.target.closest || !ev.target.closest('#countryPicker, .af-country')) { closeCountryPicker(); document.removeEventListener('click', off); } }), 0);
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
    for (const id of ['loginDial', 'regDial', 'forgotDial']) { const el = $(id); if (el) { el.innerHTML = flagSvg(REGION.key) + '<span>' + esc(d) + '</span>'; el.setAttribute('data-no-i18n', ''); el.setAttribute('aria-label', regionName() + ' ' + d); } }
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
var LANG_STORE_KEY = 'choco_lang';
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
  ['Re-enter new password', 'Ddamu owandiike ekisumuluzo ekiggya', 'Weka tena nenosiri jipya', 'Saisissez à nouveau le nouveau mot de passe', 'Ongera wandike ijambobanga rishya', 'Garuka ohandiike ekisumuruzo ekisya', 'አዲሱን የይለፍ ቃል እንደገና ያስገቡ'],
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
  ['Enter gift code', '', '', 'Saisissez le code cadeau', '', '', 'የስጦታ ኮድ ያስገቡ'],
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
  // ---- Choco: text of the screens added after Petro became French-source (wheel, sign-up recovery, deposit status ...) ----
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
// inset:0 on purpose, NOT bottom:var(--nav-h). This file's own rule: the set
// of overlays a nav tap can reach is exactly the set that does not cover the
// nav bar, and every one of those has needed teardown code in showPage() to
// stop it being left floating over a screen it no longer belongs to. Covering
// the bar means a nav tap cannot land behind it at all, so this needs no
// entry in that teardown and no history entry of its own.
function langPickerHtml(){
  return LANG_ALLOWED.map(code => {
    const m = langMeta(code);
    const on = code === LANG;
    return `<button class="lang-opt${on ? ' on' : ''}" onclick="setLang('${esc(code)}')">
      <span class="lang-names"><span class="n1">${esc(m.native)}</span><span class="n2">${esc(m.name)}</span></span>
      ${on ? '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>' : ''}
    </button>`;
  }).join('');
}
function openLangPicker(){
  let bg = $('langSheetBg');
  if (!bg) {
    bg = document.createElement('div');
    bg.id = 'langSheetBg';
    bg.className = 'lang-sheet-bg';
    bg.setAttribute('data-no-i18n', '');
    bg.onclick = e => { if (e.target === bg) closeLangPicker(); };
    document.body.appendChild(bg);
  }
  // data-no-i18n on the whole sheet: every name in it is already written in
  // its own language and must never be put through the table.
  bg.innerHTML = `<div class="lang-sheet">
    <div class="lang-head"><b>${esc(t('Language'))}</b>
      <button class="lang-x" onclick="closeLangPicker()" aria-label="Close">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="lang-list">${langPickerHtml()}</div>
  </div>`;
  requestAnimationFrame(() => bg.classList.add('show'));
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
// Keep investment and payout amounts on the same cents-aware formatter.
function fmtUGXCents(n){ return fmtUGX(n); }
const _numberAnimations = new WeakMap();
function countBetweenEl(el, from, to, format, duration){
  if (!el) return;
  const previous = _numberAnimations.get(el);
  if (previous) cancelAnimationFrame(previous);
  const start = Number(from) || 0, end = Number(to) || 0;
  if (!duration || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) {
    el.textContent = format(end); return;
  }
  let began;
  const tick = now => {
    if (!el.isConnected) { _numberAnimations.delete(el); return; }
    if (began == null) began = now;
    const progress = Math.min(1, (now - began) / duration);
    el.textContent = format(start + (end - start) * (1 - Math.pow(1 - progress, 3)));
    if (progress < 1) _numberAnimations.set(el, requestAnimationFrame(tick));
    else _numberAnimations.delete(el);
  };
  _numberAnimations.set(el, requestAnimationFrame(tick));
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
// Owner: "let payment number on payment page be 07.....,no country code
// putting" -- the merchant/admin payment number stored server-side always
// stays canonical +256XXXXXXXXX; this is a DISPLAY-ONLY conversion applied
// at render time, never touching what's stored/compared. See CLAUDE.md's
// own note on why the stored format must never change.
function toLocalPhoneDisplay(num){
  const s = String(num || '').trim();
  const p = dialPlus();
  return s.indexOf(p) === 0 ? (keepsLeadZero() ? '' : '0') + s.slice(p.length) : s;
}
// Every phone field is now local-number-only -- the "+256" country code is
// a static chip next to the input (see .phone-field/.phone-prefix), not
// something typed here at all (owner: "make +256 static, so one can type
// 07xxxxxxxx or 7xxxxxxxx... just the system understand it"). Caps at 10
// digits for the "0"-leading Ugandan style ("0769968158") or 9 for the bare
// style ("769968158") -- both are accepted identically by the server's own
// cleanPhone(), so which one someone types doesn't matter. Also tolerates
// someone pasting a full number WITH the country code straight into this
// now-local-only field (strips a leading "256" back off first) rather than
// mangling it down to a wrong, truncated value.
var GIFT_CODE_REFERENCE_SVG = '<svg class="gift-reference-svg" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Gift box"><defs><linearGradient id="giftGold" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#fff3bf"/><stop offset="1" stop-color="#dba344"/></linearGradient><linearGradient id="giftRed" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#ff5c2c"/><stop offset=".5" stop-color="#e70618"/><stop offset="1" stop-color="#af0012"/></linearGradient><linearGradient id="giftSide" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#e20a1a"/><stop offset="1" stop-color="#9c0010"/></linearGradient></defs><rect x="4" y="4" width="112" height="112" rx="2" fill="url(#giftGold)"/><g fill="none" stroke-linecap="round"><path d="M60 12v17M36 21l8 12M83 21l-8 12M21 42l15 6M99 42l-15 6M24 69l11-3M96 69l-11-3" stroke="#cf2620" stroke-width="2.6"/><path d="M47 16l1 5M74 16l-1 5M17 56l5 1M103 56l-5 1M39 36l-3-3M81 36l3-3" stroke="#fff7d6" stroke-width="2"/></g><path d="m42 52 18-8 20 8-19 9Z" fill="#ffba32"/><path d="M42 53v37l19 10V61Z" fill="url(#giftRed)"/><path d="M61 61v39l19-10V53Z" fill="url(#giftSide)"/><path d="m41 52 20 9 20-9v10l-20 9-20-9Z" fill="#fb3025"/><path d="m55 58 8 4v37l-8-4Z" fill="#ffbd31"/><path d="m63 62 7-3v36l-7 4Z" fill="#ffcc48"/><path d="m55 46 8-3 7 3-7 3Z" fill="#ffe16c"/><path d="M61 46c-9-1-15-5-13-10 2-5 11 0 13 10Zm2 0c9-1 15-5 13-10-2-5-11 0-13 10Z" fill="#ffbd31" stroke="#d87016" stroke-width="1.5" stroke-linejoin="round"/><circle cx="62" cy="46" r="3.6" fill="#ffe56e"/><path d="m27 28 2 3 3-2-2 3 3 3-4-1-2 3v-4l-3-2 4-1Zm66 5 2 2 2-2-1 3 3 2-4-1-2 3v-4l-3-2 3-1Z" fill="#fff8db"/></svg>';
var ICONS = {
  // ── Choco additions ──────────────────────────────────────────────────
  grid: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.6"/><rect x="14" y="3" width="7" height="7" rx="1.6"/><rect x="3" y="14" width="7" height="7" rx="1.6"/><rect x="14" y="14" width="7" height="7" rx="1.6"/></svg>',
  megaphone: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11v2a1 1 0 0 0 1 1h2l4 4V6L6 10H4a1 1 0 0 0-1 1Z"/><path d="M14.5 8.5a4.5 4.5 0 0 1 0 7"/><path d="M17.5 5.5a8.5 8.5 0 0 1 0 13"/></svg>',
  envelope: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M4 6l8 7 8-7"/></svg>',
  // ── Choco re-theme additions: the Home mockup's own icon set (Deposit/
  // Withdraw/Invite/Support tiles, the notification bell, the gift-box
  // Daily Check-in card, the wallet-balance eye toggle, the 3 stat-card
  // glyphs) -- replacing the old Choco raster PNGs (/act-deposit.png etc.,
  // the owner's own uploaded artwork for Choco, never Choco's) with real
  // SVG, same 24x24/currentColor/1.8-1.9 stroke convention as every icon
  // above. White-on-red circle badges are painted by .home-action .badge's
  // own CSS (background var(--choco-grad)), not baked into these paths.
  bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 0 1 12 0c0 4 1.5 5.5 2 6.5H4c.5-1 2-2.5 2-6.5Z"/><path d="M9.5 18.5a2.5 2.5 0 0 0 5 0"/></svg>',
  headset: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.6"/><rect x="17" y="13" width="4" height="6" rx="1.6"/><path d="M20 19a4 4 0 0 1-4 3h-2.5"/></svg>',
  cardPlus: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5.5" width="19" height="13" rx="2.4"/><path d="M2.5 10h19"/><path d="M6.5 15h4"/><path d="M17.2 3.6v5.2M14.6 6.2h5.2"/></svg>',
  arrowDownTray: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12"/><path d="M7 10l5 5 5-5"/><path d="M4 19.5h16"/></svg>',
  peoplePlus: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 19c.7-3.3 3.2-5.2 6.2-5.2s5.5 1.9 6.2 5.2"/><path d="M18 4.6v5.2M15.4 7.2h5.2"/></svg>',
  giftBox: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="9.5" width="18" height="10.5" rx="1.6"/><path d="M3 13.5h18"/><path d="M12 9.5v10.5"/><path d="M12 9.5c-1.6 0-4-.7-4-3 0-1.5 1.2-2.5 2.5-2.5C12.2 4 12 7 12 9.5Z"/><path d="M12 9.5c1.6 0 4-.7 4-3 0-1.5-1.2-2.5-2.5-2.5C11.8 4 12 7 12 9.5Z"/></svg>',
  rulesGavel: '<svg width="34" height="34" viewBox="0 0 384 333" fill="currentColor" fill-rule="evenodd" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><path d="M125.5,0.0 126.0,-0.5 133.0,-0.5 134.0,0.5 136.0,0.5 137.0,1.5 139.0,1.5 140.0,2.5 141.0,2.5 142.0,3.5 144.0,3.5 145.0,4.5 147.0,4.5 148.0,5.5 149.0,5.5 150.0,6.5 152.0,6.5 153.0,7.5 154.0,7.5 155.0,8.5 157.0,8.5 158.0,9.5 160.0,9.5 161.0,10.5 162.0,10.5 163.0,11.5 165.0,11.5 166.0,12.5 168.0,12.5 169.0,13.5 170.0,13.5 171.0,14.5 173.0,14.5 174.0,15.5 176.0,15.5 177.0,16.5 178.0,16.5 179.0,17.5 181.0,17.5 182.0,18.5 183.0,18.5 184.0,19.5 186.0,19.5 187.0,20.5 189.0,20.5 190.0,21.5 191.0,21.5 192.0,22.5 194.0,22.5 195.0,23.5 197.0,23.5 198.0,24.5 199.0,24.5 200.0,25.5 202.0,25.5 203.0,26.5 205.0,26.5 206.0,27.5 207.0,27.5 208.0,28.5 210.0,28.5 211.0,29.5 212.0,29.5 213.0,30.5 215.0,30.5 216.0,31.5 218.0,31.5 219.0,32.5 220.0,32.5 221.0,33.5 223.0,33.5 224.0,34.5 226.0,34.5 227.0,35.5 228.0,35.5 229.0,36.5 231.0,36.5 232.0,37.5 233.0,37.5 234.0,38.5 235.0,38.5 236.0,39.5 237.0,39.5 239.5,42.0 239.5,43.0 241.5,45.0 241.5,46.0 242.5,47.0 242.5,57.0 241.5,58.0 241.5,60.0 240.5,61.0 240.5,63.0 239.5,64.0 239.5,65.0 238.5,66.0 238.5,68.0 237.5,69.0 237.5,71.0 236.5,72.0 236.5,73.0 235.5,74.0 235.5,75.0 234.5,76.0 234.5,77.0 233.5,78.0 233.5,79.0 231.0,81.5 230.0,81.5 228.0,83.5 226.0,83.5 225.0,84.5 218.0,84.5 216.5,86.0 216.5,87.0 215.5,88.0 215.5,90.0 214.5,91.0 214.5,92.0 213.5,93.0 213.5,95.0 212.5,96.0 212.5,98.0 211.5,99.0 211.5,100.0 210.5,101.0 210.5,103.0 209.5,104.0 209.5,106.0 208.5,107.0 208.5,108.0 207.5,109.0 207.5,111.0 206.5,112.0 206.5,113.0 205.5,114.0 205.5,116.0 204.5,117.0 204.5,120.0 205.0,120.5 207.0,120.5 208.0,121.5 210.0,121.5 211.0,122.5 214.0,122.5 215.0,123.5 217.0,123.5 218.0,124.5 221.0,124.5 222.0,125.5 224.0,125.5 225.0,126.5 227.0,126.5 230.0,123.5 232.0,123.5 233.0,122.5 236.0,122.5 237.0,123.5 239.0,123.5 240.0,124.5 242.0,124.5 243.0,125.5 244.0,125.5 245.0,126.5 247.0,126.5 248.0,127.5 250.0,127.5 251.0,128.5 252.0,128.5 253.0,129.5 255.0,129.5 256.0,130.5 258.0,130.5 259.0,131.5 260.0,131.5 261.0,132.5 263.0,132.5 264.0,133.5 266.0,133.5 267.0,134.5 268.0,134.5 269.0,135.5 271.0,135.5 272.0,136.5 273.0,136.5 274.0,137.5 276.0,137.5 277.0,138.5 279.0,138.5 280.0,139.5 281.0,139.5 282.0,140.5 284.0,140.5 285.0,141.5 287.0,141.5 288.0,142.5 289.0,142.5 290.0,143.5 292.0,143.5 293.0,144.5 294.0,144.5 295.0,145.5 297.0,145.5 298.0,146.5 300.0,146.5 301.0,147.5 302.0,147.5 303.0,148.5 305.0,148.5 306.0,149.5 308.0,149.5 309.0,150.5 310.0,150.5 311.0,151.5 313.0,151.5 314.0,152.5 316.0,152.5 317.0,153.5 318.0,153.5 319.0,154.5 321.0,154.5 322.0,155.5 323.0,155.5 324.0,156.5 326.0,156.5 327.0,157.5 329.0,157.5 330.0,158.5 331.0,158.5 332.0,159.5 334.0,159.5 335.0,160.5 337.0,160.5 338.0,161.5 339.0,161.5 340.0,162.5 342.0,162.5 343.0,163.5 345.0,163.5 346.0,164.5 347.0,164.5 348.0,165.5 350.0,165.5 351.0,166.5 352.0,166.5 353.0,167.5 355.0,167.5 356.0,168.5 358.0,168.5 359.0,169.5 360.0,169.5 361.0,170.5 363.0,170.5 364.0,171.5 366.0,171.5 367.0,172.5 368.0,172.5 369.0,173.5 371.0,173.5 372.0,174.5 374.0,174.5 375.0,175.5 376.0,175.5 377.0,176.5 378.0,176.5 379.0,177.5 380.0,177.5 381.5,179.0 381.5,180.0 382.5,181.0 382.5,182.0 383.5,183.0 383.5,187.0 382.5,188.0 382.5,190.0 381.5,191.0 381.5,193.0 380.5,194.0 380.5,195.0 379.5,196.0 379.5,198.0 378.5,199.0 378.5,201.0 377.5,202.0 377.5,203.0 376.5,204.0 376.5,206.0 375.5,207.0 375.5,208.0 374.5,209.0 374.5,211.0 373.5,212.0 373.5,213.0 372.5,214.0 372.5,215.0 369.0,218.5 366.0,218.5 365.0,219.5 364.0,219.5 363.0,218.5 360.0,218.5 359.0,217.5 358.0,217.5 357.0,216.5 355.0,216.5 354.0,215.5 352.0,215.5 351.0,214.5 350.0,214.5 349.0,213.5 347.0,213.5 346.0,212.5 345.0,212.5 344.0,211.5 342.0,211.5 341.0,210.5 339.0,210.5 338.0,209.5 337.0,209.5 336.0,208.5 334.0,208.5 333.0,207.5 331.0,207.5 330.0,206.5 329.0,206.5 328.0,205.5 326.0,205.5 325.0,204.5 323.0,204.5 322.0,203.5 321.0,203.5 320.0,202.5 318.0,202.5 317.0,201.5 316.0,201.5 315.0,200.5 313.0,200.5 312.0,199.5 310.0,199.5 309.0,198.5 308.0,198.5 307.0,197.5 305.0,197.5 304.0,196.5 302.0,196.5 301.0,195.5 300.0,195.5 299.0,194.5 297.0,194.5 296.0,193.5 295.0,193.5 294.0,192.5 292.0,192.5 291.0,191.5 289.0,191.5 288.0,190.5 287.0,190.5 286.0,189.5 284.0,189.5 283.0,188.5 281.0,188.5 280.0,187.5 279.0,187.5 278.0,186.5 276.0,186.5 275.0,185.5 273.0,185.5 272.0,184.5 271.0,184.5 270.0,183.5 268.0,183.5 267.0,182.5 266.0,182.5 265.0,181.5 263.0,181.5 262.0,180.5 260.0,180.5 259.0,179.5 258.0,179.5 257.0,178.5 255.0,178.5 254.0,177.5 252.0,177.5 251.0,176.5 250.0,176.5 249.0,175.5 247.0,175.5 246.0,174.5 244.0,174.5 243.0,173.5 242.0,173.5 241.0,172.5 239.0,172.5 238.0,171.5 237.0,171.5 236.0,170.5 234.0,170.5 233.0,169.5 231.0,169.5 230.0,168.5 229.0,168.5 228.0,167.5 226.0,167.5 225.0,166.5 223.0,166.5 222.0,165.5 221.0,165.5 216.5,161.0 216.5,159.0 215.5,158.0 215.5,156.0 214.0,154.5 213.0,154.5 212.0,153.5 210.0,153.5 209.0,152.5 208.0,152.5 207.0,151.5 206.0,151.5 205.0,150.5 204.0,150.5 203.0,149.5 202.0,149.5 201.0,148.5 200.0,148.5 199.0,147.5 198.0,147.5 197.0,146.5 196.0,146.5 195.0,145.5 194.0,145.5 193.5,146.0 193.5,148.0 192.5,149.0 192.5,150.0 191.5,151.0 191.5,153.0 190.5,154.0 190.5,156.0 189.5,157.0 189.5,158.0 188.5,159.0 188.5,161.0 187.5,162.0 187.5,163.0 186.5,164.0 186.5,166.0 185.5,167.0 185.5,169.0 184.5,170.0 184.5,171.0 183.5,172.0 183.5,174.0 182.5,175.0 182.5,177.0 181.5,178.0 181.5,179.0 180.5,180.0 180.5,181.0 181.0,181.5 182.0,181.5 186.5,186.0 186.5,187.0 187.5,188.0 187.5,189.0 188.5,190.0 188.5,199.0 187.5,200.0 187.5,202.0 186.5,203.0 186.5,205.0 185.5,206.0 185.5,207.0 184.5,208.0 184.5,210.0 183.5,211.0 183.5,213.0 182.5,214.0 182.5,215.0 181.5,216.0 181.5,218.0 180.5,219.0 180.5,220.0 176.0,224.5 175.0,224.5 173.0,226.5 170.0,226.5 169.0,227.5 165.0,227.5 164.0,226.5 161.0,226.5 160.0,225.5 158.0,225.5 157.0,224.5 156.0,224.5 155.0,223.5 153.0,223.5 152.0,222.5 150.0,222.5 149.0,221.5 148.0,221.5 147.0,220.5 145.0,220.5 144.0,219.5 143.0,219.5 142.0,218.5 140.0,218.5 139.0,217.5 137.0,217.5 136.0,216.5 135.0,216.5 134.0,215.5 132.0,215.5 131.0,214.5 129.0,214.5 128.0,213.5 127.0,213.5 126.0,212.5 124.0,212.5 123.0,211.5 121.0,211.5 120.0,210.5 119.0,210.5 118.0,209.5 116.0,209.5 115.0,208.5 114.0,208.5 113.0,207.5 111.0,207.5 110.0,206.5 108.0,206.5 107.0,205.5 106.0,205.5 105.0,204.5 103.0,204.5 102.0,203.5 100.0,203.5 99.0,202.5 98.0,202.5 97.0,201.5 95.0,201.5 94.0,200.5 93.0,200.5 92.0,199.5 90.0,199.5 89.0,198.5 87.0,198.5 86.0,197.5 85.0,197.5 84.0,196.5 82.0,196.5 81.0,195.5 79.0,195.5 78.0,194.5 77.0,194.5 76.0,193.5 74.0,193.5 73.0,192.5 71.0,192.5 70.0,191.5 69.0,191.5 68.0,190.5 66.0,190.5 65.0,189.5 64.0,189.5 63.0,188.5 61.0,188.5 55.5,183.0 55.5,182.0 54.5,181.0 54.5,180.0 53.5,179.0 53.5,170.0 54.5,169.0 54.5,167.0 55.5,166.0 55.5,165.0 56.5,164.0 56.5,162.0 57.5,161.0 57.5,159.0 58.5,158.0 58.5,157.0 59.5,156.0 59.5,154.0 60.5,153.0 60.5,152.0 61.5,151.0 61.5,150.0 62.5,149.0 62.5,148.0 66.0,144.5 67.0,144.5 68.0,143.5 69.0,143.5 70.0,142.5 73.0,142.5 74.0,141.5 77.0,141.5 78.0,142.5 79.0,142.5 79.5,142.0 79.5,141.0 80.5,140.0 80.5,139.0 81.5,138.0 81.5,136.0 82.5,135.0 82.5,133.0 83.5,132.0 83.5,131.0 84.5,130.0 84.5,128.0 85.5,127.0 85.5,126.0 86.5,125.0 86.5,123.0 87.5,122.0 87.5,120.0 88.5,119.0 88.5,118.0 89.5,117.0 89.5,115.0 90.5,114.0 90.5,112.0 91.5,111.0 91.5,110.0 92.5,109.0 92.5,107.0 92.0,106.5 90.0,106.5 89.0,105.5 88.0,105.5 87.0,104.5 86.0,104.5 82.5,101.0 82.5,100.0 81.5,99.0 81.5,97.0 80.5,96.0 80.5,91.0 81.5,90.0 81.5,88.0 82.5,87.0 82.5,86.0 88.0,80.5 89.0,80.5 90.0,79.5 98.0,79.5 99.0,80.5 101.0,80.5 102.0,81.5 103.5,80.0 103.5,78.0 104.5,77.0 104.5,76.0 105.5,75.0 105.5,73.0 106.5,72.0 106.5,70.0 107.5,69.0 107.5,68.0 108.5,67.0 108.5,65.0 109.5,64.0 109.5,62.0 110.5,61.0 110.5,60.0 111.5,59.0 111.5,57.0 112.5,56.0 112.5,54.0 113.5,53.0 113.5,52.0 114.5,51.0 114.5,49.0 115.5,48.0 115.5,46.0 113.0,43.5 112.0,43.5 110.5,42.0 110.5,41.0 109.5,40.0 109.5,39.0 108.5,38.0 108.5,37.0 107.5,36.0 107.5,28.0 108.5,27.0 108.5,25.0 109.5,24.0 109.5,22.0 110.5,21.0 110.5,20.0 111.5,19.0 111.5,17.0 112.5,16.0 112.5,15.0 113.5,14.0 113.5,12.0 114.5,11.0 114.5,9.0 115.5,8.0 115.5,7.0 121.0,1.5 122.0,1.5 123.0,0.5 125.0,0.5 125.5,0.0Z M127.0,6.5 126.0,7.5 125.0,7.5 121.5,11.0 121.5,12.0 120.5,13.0 120.5,15.0 119.5,16.0 119.5,18.0 118.5,19.0 118.5,20.0 117.5,21.0 117.5,23.0 116.5,24.0 116.5,26.0 115.5,27.0 115.5,28.0 114.5,29.0 114.5,35.0 116.5,37.0 116.5,38.0 118.0,39.5 119.0,39.5 120.0,40.5 122.0,40.5 123.0,41.5 125.0,41.5 126.0,42.5 127.0,42.5 128.0,43.5 130.0,43.5 131.0,44.5 133.0,44.5 134.0,45.5 135.0,45.5 136.0,46.5 138.0,46.5 139.0,47.5 141.0,47.5 142.0,48.5 143.0,48.5 144.0,49.5 146.0,49.5 147.0,50.5 148.0,50.5 149.0,51.5 151.0,51.5 152.0,52.5 154.0,52.5 155.0,53.5 156.0,53.5 157.0,54.5 159.0,54.5 160.0,55.5 162.0,55.5 163.0,56.5 164.0,56.5 165.0,57.5 167.0,57.5 168.0,58.5 169.0,58.5 170.0,59.5 172.0,59.5 173.0,60.5 175.0,60.5 176.0,61.5 177.0,61.5 178.0,62.5 180.0,62.5 181.0,63.5 183.0,63.5 184.0,64.5 185.0,64.5 186.0,65.5 188.0,65.5 189.0,66.5 191.0,66.5 192.0,67.5 193.0,67.5 194.0,68.5 196.0,68.5 197.0,69.5 198.0,69.5 199.0,70.5 201.0,70.5 202.0,71.5 204.0,71.5 205.0,72.5 206.0,72.5 207.0,73.5 209.0,73.5 210.0,74.5 212.0,74.5 213.0,75.5 214.0,75.5 215.0,76.5 217.0,76.5 218.0,77.5 224.0,77.5 226.0,75.5 227.0,75.5 227.5,75.0 227.5,74.0 229.5,72.0 229.5,70.0 230.5,69.0 230.5,67.0 231.5,66.0 231.5,65.0 232.5,64.0 232.5,62.0 233.5,61.0 233.5,59.0 234.5,58.0 234.5,57.0 235.5,56.0 235.5,49.0 233.5,47.0 233.5,46.0 233.0,45.5 232.0,45.5 231.0,44.5 230.0,44.5 229.0,43.5 227.0,43.5 226.0,42.5 225.0,42.5 224.0,41.5 222.0,41.5 221.0,40.5 220.0,40.5 219.0,39.5 217.0,39.5 216.0,38.5 214.0,38.5 213.0,37.5 211.0,37.5 210.0,36.5 209.0,36.5 208.0,35.5 206.0,35.5 205.0,34.5 204.0,34.5 203.0,33.5 201.0,33.5 200.0,32.5 199.0,32.5 198.0,31.5 196.0,31.5 195.0,30.5 193.0,30.5 192.0,29.5 191.0,29.5 190.0,28.5 188.0,28.5 187.0,27.5 185.0,27.5 184.0,26.5 183.0,26.5 182.0,25.5 180.0,25.5 179.0,24.5 177.0,24.5 176.0,23.5 175.0,23.5 174.0,22.5 172.0,22.5 171.0,21.5 170.0,21.5 169.0,20.5 167.0,20.5 166.0,19.5 164.0,19.5 163.0,18.5 162.0,18.5 161.0,17.5 159.0,17.5 158.0,16.5 156.0,16.5 155.0,15.5 154.0,15.5 153.0,14.5 151.0,14.5 150.0,13.5 148.0,13.5 147.0,12.5 146.0,12.5 145.0,11.5 143.0,11.5 142.0,10.5 141.0,10.5 140.0,9.5 138.0,9.5 137.0,8.5 135.0,8.5 134.0,7.5 133.0,7.5 132.0,6.5 127.0,6.5Z M122.0,50.5 121.5,51.0 121.5,52.0 120.5,53.0 120.5,55.0 119.5,56.0 119.5,58.0 118.5,59.0 118.5,60.0 117.5,61.0 117.5,63.0 116.5,64.0 116.5,66.0 115.5,67.0 115.5,68.0 114.5,69.0 114.5,71.0 113.5,72.0 113.5,73.0 112.5,74.0 112.5,76.0 111.5,77.0 111.5,79.0 110.5,80.0 110.5,81.0 109.5,82.0 109.5,84.0 108.5,85.0 108.5,87.0 107.5,88.0 107.5,89.0 106.5,90.0 106.5,92.0 105.5,93.0 105.5,94.0 104.5,95.0 104.5,97.0 103.5,98.0 103.5,100.0 102.5,101.0 102.5,102.0 101.5,103.0 101.5,105.0 100.5,106.0 100.5,108.0 99.5,109.0 99.5,110.0 98.5,111.0 98.5,113.0 97.5,114.0 97.5,116.0 96.5,117.0 96.5,118.0 95.5,119.0 95.5,121.0 94.5,122.0 94.5,123.0 93.5,124.0 93.5,126.0 92.5,127.0 92.5,129.0 91.5,130.0 91.5,131.0 90.5,132.0 90.5,134.0 89.5,135.0 89.5,137.0 88.5,138.0 88.5,139.0 87.5,140.0 87.5,142.0 86.5,143.0 88.0,144.5 89.0,144.5 90.0,145.5 92.0,145.5 93.0,146.5 94.0,146.5 95.0,147.5 97.0,147.5 98.0,148.5 100.0,148.5 101.0,149.5 102.0,149.5 103.0,150.5 105.0,150.5 106.0,151.5 107.0,151.5 108.0,152.5 110.0,152.5 111.0,153.5 113.0,153.5 114.0,154.5 115.0,154.5 116.0,155.5 118.0,155.5 119.0,156.5 121.0,156.5 122.0,157.5 123.0,157.5 124.0,158.5 126.0,158.5 127.0,159.5 129.0,159.5 130.0,160.5 131.0,160.5 132.0,161.5 134.0,161.5 135.0,162.5 136.0,162.5 137.0,163.5 139.0,163.5 140.0,164.5 142.0,164.5 143.0,165.5 145.0,165.5 146.0,166.5 147.0,166.5 148.0,167.5 150.0,167.5 151.0,168.5 152.0,168.5 153.0,169.5 155.0,169.5 156.0,170.5 158.0,170.5 159.0,171.5 160.0,171.5 161.0,172.5 163.0,172.5 164.0,173.5 165.0,173.5 166.0,174.5 168.0,174.5 169.0,175.5 171.0,175.5 172.0,176.5 174.0,176.5 175.5,175.0 175.5,173.0 176.5,172.0 176.5,171.0 177.5,170.0 177.5,168.0 178.5,167.0 178.5,165.0 179.5,164.0 179.5,163.0 180.5,162.0 180.5,160.0 181.5,159.0 181.5,158.0 182.5,157.0 182.5,155.0 183.5,154.0 183.5,152.0 184.5,151.0 184.5,150.0 185.5,149.0 185.5,147.0 186.5,146.0 186.5,144.0 187.5,143.0 187.5,142.0 188.5,141.0 188.5,139.0 189.5,138.0 189.5,137.0 190.5,136.0 190.5,134.0 191.5,133.0 191.5,131.0 192.5,130.0 192.5,129.0 193.5,128.0 193.5,126.0 194.5,125.0 194.5,123.0 195.5,122.0 195.5,121.0 196.5,120.0 196.5,118.0 197.5,117.0 197.5,115.0 198.5,114.0 198.5,113.0 199.5,112.0 199.5,110.0 200.5,109.0 200.5,108.0 201.5,107.0 201.5,105.0 202.5,104.0 202.5,102.0 203.5,101.0 203.5,100.0 204.5,99.0 204.5,97.0 205.5,96.0 205.5,94.0 206.5,93.0 206.5,92.0 207.5,91.0 207.5,89.0 208.5,88.0 208.5,87.0 209.5,86.0 209.5,83.0 209.0,82.5 208.0,82.5 207.0,81.5 205.0,81.5 204.0,80.5 202.0,80.5 201.0,79.5 200.0,79.5 199.0,78.5 197.0,78.5 196.0,77.5 194.0,77.5 193.0,76.5 192.0,76.5 191.0,75.5 189.0,75.5 188.0,74.5 187.0,74.5 186.0,73.5 184.0,73.5 183.0,72.5 181.0,72.5 180.0,71.5 179.0,71.5 178.0,70.5 176.0,70.5 175.0,69.5 173.0,69.5 172.0,68.5 171.0,68.5 170.0,67.5 168.0,67.5 167.0,66.5 166.0,66.5 165.0,65.5 163.0,65.5 162.0,64.5 160.0,64.5 159.0,63.5 158.0,63.5 157.0,62.5 155.0,62.5 154.0,61.5 152.0,61.5 151.0,60.5 150.0,60.5 149.0,59.5 147.0,59.5 146.0,58.5 144.0,58.5 143.0,57.5 142.0,57.5 141.0,56.5 139.0,56.5 138.0,55.5 137.0,55.5 136.0,54.5 134.0,54.5 133.0,53.5 131.0,53.5 130.0,52.5 129.0,52.5 128.0,51.5 126.0,51.5 125.0,50.5 122.0,50.5Z M72.0,149.5 71.0,150.5 70.0,150.5 68.5,152.0 68.5,153.0 67.5,154.0 67.5,155.0 66.5,156.0 66.5,157.0 65.5,158.0 65.5,160.0 64.5,161.0 64.5,162.0 63.5,163.0 63.5,165.0 62.5,166.0 62.5,168.0 61.5,169.0 61.5,170.0 60.5,171.0 60.5,178.0 65.0,182.5 67.0,182.5 68.0,183.5 69.0,183.5 70.0,184.5 72.0,184.5 73.0,185.5 74.0,185.5 75.0,186.5 77.0,186.5 78.0,187.5 80.0,187.5 81.0,188.5 82.0,188.5 83.0,189.5 85.0,189.5 86.0,190.5 88.0,190.5 89.0,191.5 90.0,191.5 91.0,192.5 93.0,192.5 94.0,193.5 96.0,193.5 97.0,194.5 98.0,194.5 99.0,195.5 101.0,195.5 102.0,196.5 103.0,196.5 104.0,197.5 106.0,197.5 107.0,198.5 109.0,198.5 110.0,199.5 111.0,199.5 112.0,200.5 114.0,200.5 115.0,201.5 117.0,201.5 118.0,202.5 119.0,202.5 120.0,203.5 122.0,203.5 123.0,204.5 125.0,204.5 126.0,205.5 127.0,205.5 128.0,206.5 130.0,206.5 131.0,207.5 132.0,207.5 133.0,208.5 135.0,208.5 136.0,209.5 138.0,209.5 139.0,210.5 140.0,210.5 141.0,211.5 143.0,211.5 144.0,212.5 146.0,212.5 147.0,213.5 148.0,213.5 149.0,214.5 151.0,214.5 152.0,215.5 154.0,215.5 155.0,216.5 156.0,216.5 157.0,217.5 159.0,217.5 160.0,218.5 161.0,218.5 162.0,219.5 164.0,219.5 165.0,220.5 168.0,220.5 169.0,219.5 171.0,219.5 174.5,216.0 174.5,215.0 175.5,214.0 175.5,212.0 176.5,211.0 176.5,209.0 177.5,208.0 177.5,207.0 178.5,206.0 178.5,204.0 179.5,203.0 179.5,202.0 180.5,201.0 180.5,199.0 181.5,198.0 181.5,192.0 180.5,191.0 180.5,190.0 178.0,187.5 177.0,187.5 176.0,186.5 175.0,186.5 174.0,185.5 172.0,185.5 171.0,184.5 169.0,184.5 168.0,183.5 167.0,183.5 166.0,182.5 164.0,182.5 163.0,181.5 161.0,181.5 160.0,180.5 159.0,180.5 158.0,179.5 156.0,179.5 155.0,178.5 154.0,178.5 153.0,177.5 151.0,177.5 150.0,176.5 148.0,176.5 147.0,175.5 146.0,175.5 145.0,174.5 143.0,174.5 142.0,173.5 140.0,173.5 139.0,172.5 138.0,172.5 137.0,171.5 135.0,171.5 134.0,170.5 132.0,170.5 131.0,169.5 130.0,169.5 129.0,168.5 127.0,168.5 126.0,167.5 125.0,167.5 124.0,166.5 122.0,166.5 121.0,165.5 119.0,165.5 118.0,164.5 117.0,164.5 116.0,163.5 114.0,163.5 113.0,162.5 111.0,162.5 110.0,161.5 109.0,161.5 108.0,160.5 106.0,160.5 105.0,159.5 104.0,159.5 103.0,158.5 101.0,158.5 100.0,157.5 98.0,157.5 97.0,156.5 96.0,156.5 95.0,155.5 93.0,155.5 92.0,154.5 91.0,154.5 90.0,153.5 88.0,153.5 87.0,152.5 85.0,152.5 84.0,151.5 83.0,151.5 82.0,150.5 80.0,150.5 79.0,149.5 72.0,149.5Z M61.5,252.0 62.0,251.5 183.0,251.5 184.0,252.5 191.0,252.5 192.0,253.5 196.0,253.5 197.0,254.5 198.0,254.5 199.0,255.5 201.0,255.5 202.0,256.5 203.0,256.5 204.0,257.5 205.0,257.5 206.0,258.5 207.0,258.5 208.0,259.5 209.0,259.5 212.0,262.5 213.0,262.5 222.5,272.0 222.5,273.0 224.5,275.0 224.5,276.0 225.5,277.0 225.5,278.0 226.5,279.0 226.5,280.0 227.5,281.0 227.5,282.0 228.5,283.0 228.5,284.0 229.5,285.0 229.5,287.0 230.5,288.0 230.5,291.0 231.5,292.0 231.5,297.0 232.5,298.0 232.5,302.0 233.0,302.5 235.0,302.5 236.0,303.5 237.0,303.5 238.0,304.5 239.0,304.5 242.5,308.0 242.5,309.0 244.5,311.0 244.5,313.0 245.5,314.0 245.5,321.0 244.5,322.0 244.5,323.0 243.5,324.0 243.5,325.0 242.5,326.0 242.5,327.0 241.0,328.5 240.0,328.5 238.0,330.5 237.0,330.5 236.0,331.5 235.0,331.5 234.0,332.5 11.0,332.5 10.0,331.5 9.0,331.5 8.0,330.5 7.0,330.5 5.0,328.5 4.0,328.5 3.5,328.0 3.5,327.0 1.5,325.0 1.5,324.0 0.5,323.0 0.5,321.0 -0.5,320.0 -0.5,314.0 0.5,313.0 0.5,312.0 1.5,311.0 1.5,310.0 2.5,309.0 2.5,308.0 5.0,305.5 6.0,305.5 8.0,303.5 10.0,303.5 11.0,302.5 13.0,302.5 13.5,302.0 13.5,295.0 14.5,294.0 14.5,290.0 15.5,289.0 15.5,287.0 16.5,286.0 16.5,284.0 17.5,283.0 17.5,282.0 18.5,281.0 18.5,280.0 19.5,279.0 19.5,278.0 20.5,277.0 20.5,276.0 22.5,274.0 22.5,273.0 27.5,268.0 27.5,267.0 30.0,264.5 31.0,264.5 34.0,261.5 35.0,261.5 37.0,259.5 38.0,259.5 40.0,257.5 41.0,257.5 42.0,256.5 43.0,256.5 44.0,255.5 46.0,255.5 47.0,254.5 49.0,254.5 50.0,253.5 53.0,253.5 54.0,252.5 61.0,252.5 61.5,252.0Z M57.0,259.5 56.0,260.5 53.0,260.5 52.0,261.5 50.0,261.5 49.0,262.5 47.0,262.5 46.0,263.5 45.0,263.5 44.0,264.5 43.0,264.5 42.0,265.5 41.0,265.5 39.0,267.5 38.0,267.5 29.5,276.0 29.5,277.0 27.5,279.0 27.5,280.0 26.5,281.0 26.5,282.0 24.5,284.0 24.5,286.0 23.5,287.0 23.5,288.0 22.5,289.0 22.5,292.0 21.5,293.0 21.5,298.0 20.5,299.0 20.5,301.0 22.0,302.5 224.0,302.5 224.5,302.0 224.5,295.0 223.5,294.0 223.5,291.0 222.5,290.0 222.5,288.0 221.5,287.0 221.5,285.0 220.5,284.0 220.5,283.0 218.5,281.0 218.5,280.0 217.5,279.0 217.5,278.0 214.5,275.0 214.5,274.0 211.0,270.5 210.0,270.5 206.0,266.5 205.0,266.5 203.0,264.5 202.0,264.5 201.0,263.5 200.0,263.5 199.0,262.5 197.0,262.5 196.0,261.5 194.0,261.5 193.0,260.5 190.0,260.5 189.0,259.5 57.0,259.5Z"/></svg>',
  // Vector redraw of the supplied sparkly Choco gift: warm red box, golden
  // ribbon and bow, plus the alternating red/yellow/white celebration marks.
  checkinCalendar: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="1.4" y="2.5" width="21.2" height="20" rx="3.1" stroke="currentColor" stroke-width="2.6"/><path d="M7.3 1v3.2m9.4-3.2v3.2" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="M8.3 9.1h2.8v2.8H8.3zm4.3 0h2.8v2.8h-2.8zm4.3 0h2.8v2.8h-2.8zM4 13.6h2.8v2.8H4zm4.3 0h2.8v2.8H8.3zm8.6 0h2.8v2.8h-2.8zM4 17.9h2.8v2.8H4zm4.3 0h2.8v2.8H8.3zm4.3 0h2.8v2.8h-2.8z" fill="currentColor"/><path d="m12.5 14.9 1.2 1.2 2.7-3.2" stroke="currentColor" stroke-width="2.1" stroke-linecap="square" stroke-linejoin="miter"/></svg>',
  coinsStack: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v5c0 1.66 3.13 3 7 3s7-1.34 7-3V6"/><path d="M5 11v5c0 1.66 3.13 3 7 3s7-1.34 7-3v-5"/></svg>',
  arrowDownCircle: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v7"/><path d="M8.7 11.2 12 14.5l3.3-3.3"/></svg>',
  arrowUpCircle: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16.5v-7"/><path d="M8.7 12.8 12 9.5l3.3 3.3"/></svg>',
  eyeOpen: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7c2.3 0 4.3.6 6 1.5M23 12s-1.4 2.5-4 4.5M14.1 14.1a3 3 0 0 1-4.2-4.2"/><path d="M3 3l18 18"/></svg>',
  chevronRight: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  // ── Account/Network/Assets screen icon set (owner's 2nd/3rd/4th mockup
  // round) -- same real-SVG replacement of the old Choco raster row icons. ──
  layers: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 2.5 8 12 13l9.5-5L12 3Z"/><path d="m2.5 13 9.5 5 9.5-5"/><path d="m2.5 18 9.5 5 9.5-5"/></svg>',
  trendUp: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 9.5 10l4.5 4.5L21 6"/><path d="M15 6h6v6"/></svg>',
  peopleGroup: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><circle cx="17" cy="9.5" r="2.6"/><path d="M2.6 19c.7-3.1 3-4.9 6.4-4.9s5.7 1.8 6.4 4.9"/><path d="M15.4 14.7c2.5.4 4 1.9 4.5 4.1"/></svg>',
  giftSmall: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="9.5" width="18" height="10.5" rx="1.6"/><path d="M3 13.5h18"/><path d="M12 9.5v10.5"/><path d="M12 9.5c-1.6 0-4-.7-4-3 0-1.5 1.2-2.5 2.5-2.5C12.2 4 12 7 12 9.5Z"/><path d="M12 9.5c1.6 0 4-.7 4-3 0-1.5-1.2-2.5-2.5-2.5C11.8 4 12 7 12 9.5Z"/></svg>',
  shieldCheck: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 5 6v5.5c0 4.6 3 7.8 7 9 4-1.2 7-4.4 7-9V6l-7-2.5Z"/><path d="m9 12 2.2 2.2L15.5 10"/></svg>',
  infoCircle: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="7.6" r="1" fill="currentColor" stroke="none"/></svg>',
  logoutArrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5"/><path d="M21 12H9"/></svg>',
  bankLink: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10 12 4l9 6"/><path d="M5 10v9M9.5 10v9M14.5 10v9M19 10v9"/><path d="M3 19h18"/></svg>',
  diamond: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 3h10l4 6-11 12L2 9l5-6Z" opacity=".92"/></svg>',
  qrCode: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14v3M14 19h3M19 19h2"/></svg>',
  linkIcon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 14.5 14.5 9.5"/><path d="M11 6.5 12.5 5A4 4 0 1 1 18 10.5L16.5 12"/><path d="M13 17.5 11.5 19A4 4 0 1 1 6 13.5L7.5 12"/></svg>',
  trophy: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4.5A2.5 2.5 0 0 0 4 11c.5.8 1.5 1.2 2.5 1"/><path d="M17 6h2.5A2.5 2.5 0 0 1 20 11c-.5.8-1.5 1.2-2.5 1"/><path d="M12 14v3"/><path d="M8.5 20.5h7"/><path d="M9.5 17.5h5v1.5a1.5 1.5 0 0 1-1.5 1.5h-2a1.5 1.5 0 0 1-1.5-1.5v-1.5Z"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M12 3.5v2.3M12 18.2v2.3M20.5 12h-2.3M5.8 12H3.5M17.7 6.3l-1.6 1.6M7.9 16.1l-1.6 1.6M17.7 17.7l-1.6-1.6M7.9 7.9 6.3 6.3"/></svg>',
  // ── Bottom nav (4 tabs, owner's mockups: Home/Assets/Network/Account) --
  // real SVG replacing the old per-tab raster PNGs (/nav-home.png etc). ──
  navHome: '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v10.5a1 1 0 0 0 1 1H9.5v-6h5v6H17.5a1 1 0 0 0 1-1V9"/></svg>',
  navPerson: '<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c1-4 4-6 7.5-6s6.5 2 7.5 6"/></svg>',
  lock: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="10" width="16" height="10" rx="2.2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>',
  keyIcon: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l2 2M14 9l2 2"/></svg>',
  telegram: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M21.5 3.5 2.9 10.6c-1.2.5-1.2 1.2-.2 1.5l4.8 1.5 1.8 5.6c.2.6.4.8.9.8.4 0 .6-.2.9-.5l2.2-2.1 4.6 3.4c.8.5 1.4.2 1.6-.8l3-14c.3-1.3-.5-1.9-1.6-1.5Z"/></svg>',
  // Real WhatsApp glyph (the handset-in-speech-bubble mark alone, not a
  // second circle -- openSupportSheet() below already draws the brand-green
  // circular badge in CSS, so a second ring baked into the SVG would just
  // double it up). Same single-path fill="currentColor" convention as the
  // telegram icon right above.
  whatsapp: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2.5c-5.26 0-9.54 4.26-9.54 9.5 0 1.68.45 3.28 1.23 4.66L2.5 21.5l5-1.22a9.55 9.55 0 0 0 4.54 1.15h.01c5.26 0 9.54-4.26 9.54-9.5 0-2.53-1-4.9-2.8-6.7a9.54 9.54 0 0 0-6.75-2.73Zm5.56 13.44c-.24.66-1.4 1.27-1.93 1.34-.5.07-1.11.1-1.79-.11a16.4 16.4 0 0 1-1.63-.6c-2.88-1.24-4.76-4.13-4.9-4.32-.14-.2-1.17-1.56-1.17-2.97 0-1.42.74-2.11 1-2.4.27-.29.58-.36.78-.36.2 0 .39 0 .56.01.18.01.42-.07.65.5.24.58.81 2 .88 2.15.07.15.12.32.02.51-.1.2-.15.32-.3.49-.14.17-.3.38-.43.51-.15.15-.3.31-.13.6.17.3.77 1.27 1.65 2.06 1.14 1.01 2.1 1.33 2.4 1.48.3.15.47.13.65-.08.17-.2.73-.85.93-1.15.19-.29.39-.24.65-.14.27.09 1.7.8 2 .95.29.14.48.21.55.33.07.13.07.72-.17 1.4Z"/></svg>',
  warnTriangle: '<svg width="46" height="46" viewBox="0 0 24 24" fill="none"><path d="M12 3 2 20h20L12 3Z" fill="#ffb000" stroke="#a66a00" stroke-width="1"/><path d="M12 10v4" stroke="#5a3d00" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17" r="1.1" fill="#5a3d00"/></svg>',
  wheel: '<img class="wheel-art" src="data:image/png;base64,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" alt="" draggable="false">',
  bell: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
  bell:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10a6 6 0 1 1 12 0c0 4 1.5 5.5 1.5 5.5H4.5S6 14 6 10Z"/><path d="M10 19a2 2 0 0 0 4 0"/></svg>',
  deposit: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v8"/><path d="M8.5 12 12 15.5 15.5 12"/></svg>',
  withdraw: '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16.5v-8"/><path d="M8.5 12 12 8.5 15.5 12"/></svg>',
  chev: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>',
  backArrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>',
  home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9a1 1 0 0 0 1 1H10v-5.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V20h3.5a1 1 0 0 0 1-1v-9"/></svg>',
  box: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1536 1536" width="26" height="26"><path d="M 505 1108 L 509 1125 L 521 1146 L 536 1161 L 546 1167 L 572 1175 L 597 1174 L 616 1168 L 628 1161 L 646 1143 L 659 1116 L 659 1107 L 649 1106 L 646 1109 L 645 1115 L 635 1131 L 617 1147 L 600 1154 L 578 1156 L 565 1154 L 547 1146 L 528 1129 L 521 1118 L 517 1106 L 508 1106 Z M 617 1024 L 615 1026 L 615 1084 L 620 1087 L 628 1086 L 630 1083 L 629 1069 L 634 1065 L 638 1072 L 641 1083 L 647 1087 L 655 1086 L 656 1083 L 649 1065 L 649 1057 L 654 1048 L 654 1037 L 651 1030 L 648 1027 L 640 1024 Z M 633 1036 L 637 1037 L 640 1041 L 640 1047 L 635 1052 L 629 1049 L 629 1040 Z M 578 1024 L 575 1028 L 576 1037 L 574 1084 L 576 1086 L 603 1087 L 607 1084 L 607 1076 L 592 1075 L 589 1070 L 591 1063 L 602 1061 L 604 1059 L 604 1055 L 600 1050 L 593 1050 L 589 1046 L 589 1043 L 593 1037 L 603 1037 L 605 1034 L 605 1027 L 602 1024 Z M 537 1024 L 534 1028 L 534 1084 L 537 1087 L 562 1087 L 566 1084 L 566 1077 L 563 1075 L 551 1075 L 549 1073 L 549 1066 L 554 1062 L 562 1061 L 563 1053 L 561 1051 L 551 1049 L 548 1043 L 552 1037 L 563 1037 L 565 1028 L 561 1024 Z M 489 1024 L 486 1028 L 487 1084 L 488 1086 L 500 1087 L 517 1085 L 525 1078 L 527 1071 L 526 1063 L 521 1056 L 521 1051 L 525 1040 L 524 1035 L 518 1027 L 513 1025 Z M 503 1061 L 508 1061 L 512 1065 L 511 1073 L 508 1075 L 503 1075 L 501 1073 L 501 1063 Z M 503 1036 L 506 1036 L 510 1039 L 511 1043 L 507 1048 L 503 1048 L 501 1046 L 501 1039 Z M 582 937 L 575 949 L 566 949 L 567 970 L 565 972 L 559 968 L 547 967 L 543 973 L 546 979 L 546 984 L 543 988 L 550 996 L 560 1001 L 558 1008 L 560 1010 L 571 1010 L 579 1006 L 582 1013 L 585 1015 L 583 1011 L 585 1005 L 596 1010 L 605 1010 L 608 1008 L 607 1001 L 620 992 L 622 971 L 617 967 L 609 968 L 602 972 L 599 976 L 597 973 L 599 968 L 598 957 L 600 949 L 592 948 L 586 938 Z M 507 963 L 509 971 L 514 971 L 517 968 L 519 954 L 526 936 L 536 922 L 545 914 L 566 904 L 588 902 L 601 904 L 614 910 L 623 917 L 638 935 L 645 950 L 649 969 L 651 971 L 657 971 L 659 969 L 659 958 L 652 933 L 645 918 L 631 901 L 615 890 L 602 885 L 591 883 L 574 883 L 558 887 L 556 889 L 550 890 L 532 903 L 519 920 L 512 935 Z M 808 881 L 805 882 L 798 890 L 797 903 L 801 912 L 805 916 L 812 917 L 813 916 L 811 914 L 808 902 Z M 491 946 L 490 969 L 492 971 L 499 971 L 501 969 L 504 946 L 509 929 L 515 916 L 522 906 L 536 892 L 557 880 L 571 876 L 593 876 L 615 883 L 630 893 L 642 905 L 652 920 L 659 936 L 659 941 L 663 952 L 664 966 L 666 970 L 676 970 L 676 953 L 673 946 L 673 938 L 663 911 L 652 893 L 641 880 L 627 869 L 615 862 L 594 856 L 571 856 L 558 859 L 543 866 L 529 876 L 515 890 L 502 910 L 494 932 Z M 825 719 L 816 735 L 808 734 L 805 736 L 806 747 L 804 750 L 804 758 L 810 768 L 809 772 L 799 760 L 789 759 L 782 755 L 779 757 L 779 762 L 774 766 L 774 769 L 779 775 L 779 779 L 775 785 L 787 795 L 796 797 L 798 799 L 797 802 L 793 805 L 793 808 L 801 813 L 806 814 L 820 806 L 823 806 L 824 823 L 826 825 L 828 823 L 828 807 L 830 805 L 846 812 L 858 810 L 859 805 L 854 802 L 854 799 L 864 796 L 878 785 L 873 777 L 879 768 L 879 766 L 873 760 L 873 757 L 870 756 L 864 760 L 857 759 L 842 775 L 841 771 L 844 768 L 849 755 L 847 748 L 848 735 L 838 735 L 830 721 Z M 838 686 L 838 690 L 847 691 L 864 697 L 885 710 L 906 733 L 913 744 L 921 763 L 926 765 L 927 760 L 913 731 L 903 718 L 888 704 L 864 690 L 844 685 Z M 600 525 L 596 528 L 594 533 L 595 554 L 599 557 L 610 556 L 611 553 L 602 548 L 609 541 L 609 539 L 601 534 L 610 530 L 608 526 Z M 574 526 L 573 552 L 576 556 L 588 557 L 591 554 L 590 552 L 583 548 L 584 544 L 588 540 L 581 534 L 589 531 L 590 528 L 586 525 Z M 557 525 L 553 530 L 553 554 L 558 557 L 564 557 L 569 555 L 567 551 L 561 548 L 567 542 L 567 540 L 563 537 L 563 533 L 568 530 L 568 527 Z M 533 525 L 530 527 L 528 533 L 529 556 L 545 556 L 549 551 L 547 531 L 544 526 Z M 1182 285 L 1177 280 L 1166 274 L 1083 273 L 1073 274 L 1064 278 L 1055 290 L 1051 314 L 1053 319 L 1060 325 L 1055 350 L 1055 360 L 1061 370 L 1061 381 L 1059 385 L 1050 455 L 1048 458 L 1047 477 L 1045 481 L 1044 499 L 1042 505 L 1037 563 L 1037 599 L 1035 603 L 1034 614 L 1026 633 L 1003 661 L 990 684 L 983 706 L 979 728 L 979 737 L 983 742 L 993 745 L 1001 744 L 1006 714 L 1014 690 L 1027 667 L 1039 651 L 1040 655 L 1028 679 L 1020 707 L 1020 715 L 1017 727 L 1017 751 L 1025 759 L 1053 759 L 1074 768 L 1086 780 L 1095 785 L 1097 798 L 1094 801 L 1087 797 L 1079 796 L 1070 785 L 1057 777 L 1047 775 L 1025 777 L 1021 776 L 1003 763 L 991 759 L 973 758 L 963 759 L 951 763 L 935 773 L 924 786 L 903 790 L 890 800 L 884 808 L 880 810 L 865 811 L 857 814 L 845 821 L 838 829 L 831 842 L 829 851 L 829 872 L 822 882 L 818 892 L 817 923 L 814 927 L 754 928 L 751 923 L 753 918 L 765 916 L 767 913 L 772 912 L 753 913 L 751 910 L 752 902 L 757 899 L 781 896 L 789 893 L 794 882 L 800 876 L 815 867 L 813 863 L 753 862 L 751 860 L 752 855 L 755 853 L 812 854 L 818 850 L 818 846 L 816 843 L 757 844 L 751 840 L 748 789 L 746 786 L 742 763 L 739 758 L 739 747 L 752 726 L 766 711 L 788 697 L 810 690 L 817 690 L 821 685 L 799 687 L 787 691 L 770 700 L 753 715 L 745 725 L 738 738 L 735 740 L 732 738 L 731 732 L 726 722 L 728 716 L 747 694 L 766 680 L 788 670 L 812 665 L 837 665 L 849 667 L 875 676 L 899 691 L 920 713 L 930 728 L 940 748 L 945 749 L 954 745 L 962 744 L 966 740 L 967 735 L 967 660 L 964 608 L 958 589 L 948 570 L 937 556 L 917 536 L 911 527 L 906 514 L 904 503 L 899 415 L 897 409 L 892 334 L 890 329 L 889 302 L 887 297 L 886 272 L 883 255 L 883 248 L 890 235 L 889 223 L 883 208 L 884 204 L 889 200 L 890 197 L 889 179 L 881 169 L 868 164 L 786 164 L 774 168 L 769 172 L 763 182 L 761 193 L 762 198 L 768 204 L 768 213 L 763 227 L 763 239 L 768 246 L 770 253 L 765 312 L 763 318 L 762 345 L 759 363 L 759 380 L 757 389 L 749 509 L 745 523 L 741 530 L 721 550 L 701 578 L 687 611 L 683 633 L 684 668 L 687 681 L 710 748 L 714 769 L 715 788 L 717 792 L 717 1277 L 713 1291 L 706 1298 L 701 1300 L 698 1297 L 703 1284 L 703 796 L 701 789 L 700 770 L 693 738 L 673 684 L 667 656 L 659 558 L 656 547 L 656 534 L 653 521 L 653 510 L 645 448 L 645 435 L 642 424 L 642 412 L 637 374 L 637 365 L 645 355 L 645 341 L 639 317 L 646 310 L 648 304 L 648 294 L 642 278 L 634 271 L 621 267 L 534 268 L 529 271 L 519 282 L 515 289 L 515 309 L 522 317 L 522 322 L 518 335 L 517 354 L 519 360 L 526 367 L 521 421 L 518 435 L 518 448 L 515 459 L 515 474 L 512 489 L 512 503 L 505 558 L 504 581 L 502 586 L 496 659 L 491 686 L 471 736 L 463 774 L 460 802 L 460 1248 L 461 1277 L 463 1285 L 468 1291 L 472 1293 L 473 1290 L 474 880 L 472 800 L 474 789 L 474 774 L 481 746 L 501 704 L 507 685 L 512 619 L 516 587 L 513 581 L 518 574 L 526 494 L 529 481 L 529 467 L 532 455 L 536 394 L 538 386 L 537 383 L 539 376 L 546 373 L 552 374 L 554 376 L 549 478 L 544 483 L 534 484 L 532 490 L 534 492 L 615 491 L 632 493 L 635 496 L 632 499 L 632 523 L 628 526 L 618 526 L 616 528 L 615 551 L 616 555 L 620 557 L 625 552 L 627 552 L 629 556 L 635 561 L 636 575 L 641 580 L 650 580 L 652 582 L 619 587 L 540 587 L 527 584 L 522 588 L 523 592 L 537 596 L 540 601 L 535 664 L 535 683 L 532 700 L 528 711 L 501 764 L 491 794 L 487 821 L 487 928 L 490 930 L 495 911 L 506 892 L 515 880 L 530 866 L 550 855 L 563 851 L 576 849 L 595 850 L 605 852 L 623 859 L 634 866 L 653 884 L 665 902 L 673 919 L 682 958 L 680 1019 L 677 1023 L 666 1027 L 659 1036 L 660 1051 L 666 1058 L 675 1062 L 679 1067 L 679 1070 L 676 1074 L 662 1074 L 660 1080 L 662 1085 L 669 1088 L 674 1088 L 679 1092 L 680 1104 L 676 1109 L 667 1109 L 664 1112 L 659 1131 L 652 1145 L 642 1158 L 634 1165 L 620 1174 L 602 1181 L 584 1184 L 574 1184 L 559 1181 L 534 1168 L 519 1153 L 505 1130 L 500 1109 L 492 1109 L 488 1111 L 488 1119 L 498 1151 L 505 1164 L 515 1177 L 529 1191 L 546 1202 L 562 1208 L 575 1210 L 598 1209 L 612 1205 L 639 1188 L 659 1165 L 669 1145 L 676 1121 L 678 1118 L 681 1120 L 679 1133 L 673 1151 L 667 1163 L 653 1183 L 640 1196 L 627 1205 L 612 1212 L 593 1216 L 563 1215 L 552 1212 L 534 1203 L 515 1187 L 501 1169 L 490 1147 L 486 1143 L 488 1290 L 495 1295 L 504 1297 L 533 1299 L 538 1301 L 569 1302 L 609 1307 L 571 1311 L 520 1311 L 483 1308 L 480 1306 L 470 1305 L 462 1301 L 453 1292 L 447 1277 L 446 809 L 449 776 L 454 748 L 460 727 L 474 693 L 480 665 L 480 640 L 476 608 L 474 603 L 474 590 L 471 580 L 470 562 L 468 557 L 463 502 L 460 488 L 460 475 L 457 463 L 457 451 L 454 439 L 455 432 L 460 424 L 460 416 L 457 409 L 454 392 L 464 377 L 463 360 L 459 352 L 452 344 L 441 339 L 342 339 L 330 344 L 323 353 L 319 362 L 320 381 L 329 390 L 325 423 L 327 429 L 332 434 L 333 443 L 329 463 L 329 481 L 327 488 L 322 552 L 316 594 L 315 618 L 313 622 L 312 645 L 308 673 L 308 692 L 315 703 L 321 707 L 323 704 L 326 664 L 329 651 L 329 639 L 324 634 L 327 631 L 379 642 L 391 646 L 409 646 L 457 632 L 466 631 L 468 633 L 461 638 L 428 646 L 423 649 L 405 654 L 387 652 L 380 649 L 374 649 L 348 642 L 343 646 L 343 665 L 337 725 L 338 737 L 342 739 L 353 739 L 367 742 L 371 745 L 385 749 L 407 762 L 419 774 L 429 790 L 435 808 L 435 825 L 432 837 L 428 839 L 421 829 L 421 814 L 415 794 L 406 781 L 398 773 L 386 766 L 375 762 L 369 762 L 357 756 L 328 753 L 322 747 L 318 729 L 309 715 L 298 705 L 286 698 L 270 693 L 251 693 L 235 698 L 226 704 L 213 718 L 197 722 L 185 728 L 178 735 L 168 752 L 153 753 L 137 762 L 133 762 L 125 766 L 113 776 L 106 791 L 106 809 L 99 824 L 97 833 L 99 851 L 103 859 L 117 877 L 116 912 L 113 921 L 113 935 L 105 987 L 103 990 L 102 1007 L 100 1011 L 99 1065 L 106 1105 L 113 1124 L 113 1128 L 130 1171 L 141 1217 L 141 1228 L 143 1236 L 141 1263 L 138 1276 L 130 1294 L 130 1299 L 127 1306 L 127 1314 L 130 1325 L 139 1338 L 125 1346 L 83 1358 L 1487 1358 L 1481 1355 L 1468 1353 L 1463 1350 L 1458 1350 L 1442 1344 L 1432 1338 L 1432 1334 L 1439 1324 L 1440 1306 L 1436 1292 L 1435 1274 L 1427 1254 L 1427 1235 L 1433 1161 L 1435 1156 L 1436 1133 L 1439 1117 L 1446 1038 L 1449 1025 L 1456 946 L 1456 834 L 1469 812 L 1471 802 L 1470 786 L 1463 771 L 1450 757 L 1449 747 L 1442 734 L 1432 725 L 1412 718 L 1404 711 L 1389 704 L 1357 704 L 1337 712 L 1333 709 L 1332 702 L 1326 690 L 1315 678 L 1307 673 L 1263 659 L 1239 660 L 1222 669 L 1207 684 L 1202 682 L 1202 677 L 1205 673 L 1206 667 L 1222 652 L 1222 650 L 1206 629 L 1202 616 L 1200 599 L 1200 555 L 1195 485 L 1192 469 L 1192 456 L 1189 445 L 1189 436 L 1180 382 L 1180 369 L 1185 360 L 1185 351 L 1180 325 L 1188 315 L 1189 309 L 1188 298 Z M 1275 1250 L 1280 1252 L 1277 1257 L 1273 1253 Z M 1333 1248 L 1338 1247 L 1340 1252 L 1338 1254 L 1334 1254 Z M 1301 1237 L 1305 1241 L 1305 1246 L 1301 1250 L 1297 1251 L 1292 1246 L 1292 1241 L 1296 1237 Z M 227 1213 L 232 1217 L 232 1221 L 228 1225 L 225 1224 L 221 1218 L 224 1214 Z M 285 1212 L 290 1214 L 288 1219 L 284 1219 L 282 1217 Z M 1308 1195 L 1313 1194 L 1318 1199 L 1318 1203 L 1314 1208 L 1310 1208 L 1305 1204 L 1305 1199 Z M 1345 1190 L 1349 1193 L 1346 1198 L 1344 1198 L 1342 1195 Z M 335 1179 L 339 1184 L 339 1199 L 335 1202 L 333 1197 L 333 1183 Z M 279 1169 L 283 1169 L 288 1174 L 287 1181 L 281 1185 L 274 1181 L 274 1173 Z M 1296 1165 L 1301 1165 L 1305 1169 L 1305 1173 L 1301 1177 L 1296 1177 L 1292 1172 Z M 1359 1151 L 1365 1151 L 1370 1157 L 1369 1161 L 1363 1166 L 1358 1165 L 1354 1160 L 1354 1156 Z M 238 1151 L 247 1152 L 253 1157 L 255 1162 L 255 1168 L 253 1172 L 245 1178 L 237 1177 L 230 1170 L 230 1159 Z M 248 1159 L 241 1159 L 238 1166 L 241 1169 L 247 1168 L 250 1164 Z M 751 1152 L 755 1150 L 770 1161 L 786 1167 L 815 1171 L 817 1173 L 818 1179 L 817 1191 L 812 1193 L 794 1192 L 774 1188 L 756 1181 L 751 1176 Z M 1333 1137 L 1338 1137 L 1342 1142 L 1342 1145 L 1337 1150 L 1333 1150 L 1328 1145 L 1328 1142 Z M 1360 1100 L 1363 1100 L 1367 1104 L 1366 1109 L 1362 1112 L 1356 1108 L 1356 1104 Z M 1302 1095 L 1310 1095 L 1316 1101 L 1315 1110 L 1307 1116 L 1300 1114 L 1295 1107 L 1296 1101 Z M 410 1093 L 411 1100 L 407 1132 L 402 1150 L 401 1165 L 398 1172 L 396 1173 L 394 1164 L 395 1144 L 406 1099 Z M 262 1072 L 269 1072 L 278 1080 L 280 1084 L 279 1093 L 272 1100 L 260 1100 L 254 1095 L 251 1089 L 251 1084 L 254 1078 Z M 267 1080 L 263 1083 L 262 1088 L 265 1092 L 270 1092 L 274 1088 L 274 1084 Z M 1355 1066 L 1362 1066 L 1364 1073 L 1360 1076 L 1356 1076 L 1353 1073 Z M 1314 1062 L 1319 1060 L 1327 1062 L 1330 1067 L 1330 1073 L 1325 1078 L 1316 1078 L 1311 1071 L 1311 1067 Z M 754 1060 L 812 1059 L 817 1062 L 818 1160 L 816 1164 L 800 1164 L 777 1157 L 765 1150 L 752 1138 L 751 1063 Z M 300 1042 L 304 1042 L 306 1045 L 303 1050 L 301 1050 L 298 1046 Z M 678 1036 L 681 1039 L 680 1047 L 676 1047 L 674 1045 L 673 1039 Z M 1321 1033 L 1324 1033 L 1328 1038 L 1325 1044 L 1320 1044 L 1316 1040 L 1316 1037 Z M 187 1031 L 192 1033 L 197 1040 L 196 1046 L 190 1051 L 185 1051 L 178 1045 L 179 1036 Z M 1382 1020 L 1386 1020 L 1392 1026 L 1392 1032 L 1390 1036 L 1384 1039 L 1378 1038 L 1374 1034 L 1373 1030 L 1374 1026 Z M 225 1018 L 231 1017 L 237 1022 L 238 1029 L 235 1033 L 227 1035 L 221 1031 L 220 1024 Z M 1306 1001 L 1314 1000 L 1316 1003 L 1316 1008 L 1312 1011 L 1307 1010 L 1305 1007 Z M 1359 992 L 1363 992 L 1367 996 L 1367 1001 L 1362 1006 L 1358 1005 L 1354 1001 L 1356 994 Z M 178 978 L 183 978 L 186 982 L 185 988 L 181 991 L 174 987 L 174 981 Z M 156 978 L 161 998 L 161 1010 L 169 1064 L 171 1067 L 172 1077 L 178 1094 L 182 1113 L 185 1119 L 185 1124 L 191 1140 L 196 1170 L 198 1174 L 199 1189 L 202 1199 L 202 1212 L 205 1225 L 205 1236 L 202 1239 L 193 1239 L 190 1235 L 190 1209 L 185 1171 L 158 1072 L 154 1042 L 153 1018 L 154 985 Z M 1307 971 L 1312 972 L 1315 976 L 1311 982 L 1307 982 L 1303 977 Z M 1335 966 L 1338 965 L 1344 970 L 1345 973 L 1341 979 L 1334 979 L 1331 975 L 1331 970 Z M 214 965 L 219 965 L 222 968 L 222 973 L 218 976 L 213 975 L 211 972 L 211 969 Z M 1383 957 L 1389 958 L 1393 963 L 1392 970 L 1387 975 L 1381 975 L 1376 968 L 1378 960 Z M 298 949 L 300 946 L 303 946 L 305 951 L 300 953 Z M 1355 939 L 1358 943 L 1358 946 L 1352 949 L 1349 946 L 1349 942 L 1352 939 Z M 816 938 L 818 944 L 817 1047 L 754 1048 L 751 1045 L 751 1036 L 754 1033 L 772 1031 L 775 1027 L 775 1016 L 764 1013 L 759 1007 L 759 1001 L 763 997 L 772 995 L 772 984 L 769 982 L 764 982 L 760 977 L 760 973 L 764 968 L 772 967 L 773 956 L 772 954 L 755 953 L 751 947 L 752 941 L 755 938 Z M 785 953 L 783 956 L 783 1027 L 788 1032 L 805 1033 L 811 1029 L 812 1019 L 809 1014 L 804 1014 L 801 1012 L 800 1004 L 801 1000 L 805 996 L 811 995 L 812 987 L 810 983 L 806 983 L 801 980 L 800 973 L 803 969 L 810 967 L 811 956 L 809 954 Z M 1295 930 L 1300 930 L 1305 935 L 1305 939 L 1300 945 L 1294 945 L 1289 939 L 1290 934 Z M 248 919 L 256 921 L 261 926 L 264 933 L 261 942 L 255 948 L 250 949 L 242 948 L 234 938 L 234 931 L 236 926 L 242 921 Z M 249 927 L 244 931 L 244 937 L 247 939 L 253 939 L 256 937 L 257 931 L 254 928 Z M 184 914 L 194 913 L 198 916 L 201 922 L 199 929 L 193 934 L 188 934 L 179 925 L 180 919 Z M 1375 911 L 1382 911 L 1387 917 L 1386 923 L 1380 928 L 1374 927 L 1370 921 L 1371 915 Z M 1278 905 L 1284 904 L 1285 908 L 1280 910 Z M 1324 895 L 1332 897 L 1337 905 L 1336 912 L 1331 917 L 1321 917 L 1316 913 L 1315 910 L 1316 901 Z M 1378 894 L 1379 889 L 1386 891 L 1383 896 Z M 1238 882 L 1244 883 L 1247 887 L 1247 892 L 1242 897 L 1238 897 L 1233 891 L 1234 886 Z M 784 885 L 784 888 L 779 893 L 754 896 L 751 892 L 752 884 L 756 882 L 777 881 Z M 389 883 L 439 881 L 443 884 L 443 906 L 441 909 L 437 910 L 425 907 L 403 906 L 400 904 L 385 904 L 377 907 L 372 912 L 368 920 L 357 964 L 352 1020 L 352 1069 L 357 1126 L 368 1169 L 374 1181 L 384 1194 L 406 1212 L 421 1219 L 437 1223 L 442 1227 L 443 1256 L 438 1259 L 424 1256 L 402 1247 L 381 1233 L 366 1218 L 354 1201 L 344 1179 L 343 1172 L 337 1157 L 330 1118 L 326 1063 L 326 1038 L 329 986 L 337 939 L 343 919 L 353 902 L 367 890 Z M 1290 879 L 1293 879 L 1297 884 L 1294 889 L 1289 889 L 1286 885 Z M 1393 876 L 1395 873 L 1399 873 L 1401 878 L 1396 881 Z M 1358 868 L 1362 874 L 1361 877 L 1355 881 L 1350 877 L 1350 873 L 1353 869 Z M 1322 853 L 1328 855 L 1331 860 L 1329 866 L 1325 869 L 1321 869 L 1316 864 L 1317 857 Z M 1248 852 L 1255 853 L 1260 859 L 1258 866 L 1252 870 L 1246 869 L 1241 863 L 1242 857 Z M 1427 845 L 1430 850 L 1430 930 L 1428 969 L 1422 1024 L 1422 1039 L 1419 1053 L 1419 1067 L 1408 1162 L 1408 1179 L 1405 1195 L 1403 1255 L 1405 1265 L 1411 1276 L 1412 1295 L 1416 1311 L 1415 1319 L 1407 1326 L 1383 1330 L 1317 1331 L 1285 1328 L 1279 1325 L 1275 1320 L 1396 1318 L 1403 1314 L 1402 1304 L 1397 1300 L 1374 1305 L 1352 1306 L 1344 1308 L 1306 1308 L 1300 1306 L 1278 1305 L 1270 1300 L 1282 1297 L 1309 1295 L 1397 1295 L 1399 1290 L 1398 1281 L 1393 1276 L 1382 1278 L 1376 1281 L 1339 1286 L 1292 1286 L 1270 1284 L 1261 1281 L 1252 1275 L 1255 1273 L 1346 1274 L 1384 1272 L 1391 1270 L 1391 1211 L 1394 1194 L 1395 1164 L 1397 1156 L 1402 1090 L 1405 1075 L 1405 1059 L 1408 1044 L 1408 1026 L 1412 988 L 1414 918 L 1413 847 L 1417 844 Z M 965 786 L 978 784 L 993 787 L 1004 794 L 1014 807 L 1020 807 L 1025 804 L 1032 803 L 1046 804 L 1058 814 L 1065 824 L 1085 824 L 1096 837 L 1110 832 L 1118 832 L 1126 835 L 1137 848 L 1140 860 L 1145 870 L 1146 880 L 1143 889 L 1135 897 L 1123 903 L 1123 920 L 1125 922 L 1201 922 L 1214 924 L 1223 928 L 1233 936 L 1243 955 L 1247 980 L 1250 987 L 1251 1001 L 1253 1005 L 1258 1064 L 1257 1141 L 1250 1193 L 1239 1215 L 1227 1226 L 1212 1233 L 1132 1234 L 1130 1237 L 1131 1255 L 1133 1259 L 1134 1279 L 1137 1290 L 1137 1303 L 1128 1309 L 1099 1314 L 1060 1316 L 1043 1319 L 928 1319 L 912 1316 L 892 1316 L 857 1311 L 844 1308 L 837 1301 L 845 1229 L 848 1163 L 849 994 L 845 988 L 842 976 L 842 967 L 848 946 L 848 937 L 842 926 L 842 909 L 848 897 L 856 889 L 856 883 L 851 870 L 851 862 L 855 850 L 864 841 L 877 835 L 898 837 L 904 822 L 909 817 L 921 812 L 932 814 L 936 813 L 939 806 L 950 794 Z M 864 1265 L 864 1269 L 867 1274 L 879 1277 L 933 1278 L 952 1280 L 1087 1278 L 1108 1275 L 1112 1272 L 1112 1264 L 1109 1261 L 1103 1261 L 1094 1264 L 1084 1264 L 1073 1267 L 1011 1271 L 936 1270 L 902 1267 L 891 1264 L 881 1264 L 872 1261 L 866 1261 Z M 1125 968 L 1123 970 L 1123 1035 L 1125 1059 L 1124 1071 L 1127 1185 L 1131 1188 L 1195 1187 L 1202 1185 L 1205 1182 L 1209 1171 L 1215 1111 L 1215 1066 L 1213 1033 L 1205 981 L 1202 973 L 1196 968 Z M 1183 974 L 1194 975 L 1197 980 L 1200 1001 L 1202 1005 L 1203 1020 L 1205 1024 L 1206 1051 L 1208 1061 L 1208 1110 L 1206 1118 L 1205 1146 L 1203 1149 L 1203 1159 L 1200 1174 L 1197 1178 L 1190 1181 L 1185 1179 L 1184 1171 L 1192 1121 L 1192 1049 L 1184 993 L 1180 978 Z M 1125 937 L 1122 939 L 1122 948 L 1125 952 L 1193 952 L 1204 956 L 1208 960 L 1212 967 L 1219 1002 L 1219 1011 L 1223 1030 L 1226 1076 L 1226 1117 L 1223 1154 L 1219 1170 L 1219 1177 L 1212 1192 L 1204 1199 L 1194 1202 L 1131 1202 L 1126 1206 L 1126 1213 L 1132 1219 L 1197 1219 L 1211 1216 L 1223 1209 L 1233 1194 L 1236 1184 L 1241 1141 L 1241 1046 L 1236 1001 L 1226 956 L 1222 948 L 1216 942 L 1203 937 Z M 877 886 L 876 890 L 883 900 L 890 903 L 905 902 L 912 904 L 919 919 L 915 923 L 883 924 L 876 930 L 875 934 L 873 1012 L 872 1216 L 870 1230 L 871 1249 L 876 1253 L 894 1256 L 926 1258 L 1050 1258 L 1084 1256 L 1106 1251 L 1110 1244 L 1106 1183 L 1105 1045 L 1103 1019 L 1102 932 L 1100 927 L 1095 923 L 1066 923 L 1064 920 L 1066 911 L 1069 907 L 1084 906 L 1089 902 L 1091 898 L 1090 895 L 1085 893 L 1074 898 L 1058 897 L 1054 904 L 1050 922 L 1046 928 L 1040 931 L 1032 930 L 1024 924 L 1020 916 L 1019 907 L 1016 904 L 1011 906 L 1000 906 L 987 901 L 992 919 L 992 930 L 989 937 L 976 953 L 973 967 L 964 975 L 952 976 L 948 975 L 940 967 L 937 961 L 935 946 L 938 936 L 938 919 L 934 908 L 928 899 L 928 895 L 926 893 L 916 894 L 903 891 L 888 893 Z M 960 1010 L 963 1015 L 963 1052 L 965 1079 L 966 1221 L 963 1224 L 958 1225 L 952 1220 L 953 1119 L 955 1115 L 955 1015 Z M 1011 961 L 1013 963 L 1013 1090 L 1015 1093 L 1016 1220 L 1011 1225 L 1007 1225 L 1001 1218 L 1003 1175 L 1003 1106 L 1006 1061 L 1007 965 Z M 1067 953 L 1069 974 L 1071 1219 L 1066 1225 L 1063 1226 L 1058 1222 L 1057 1209 L 1059 1108 L 1061 1081 L 1062 973 L 1064 967 L 1064 956 Z M 912 953 L 914 963 L 914 1064 L 916 1107 L 917 1220 L 912 1225 L 908 1225 L 904 1219 L 904 1202 L 906 1178 L 908 974 L 909 961 Z M 891 931 L 897 939 L 900 1029 L 897 1236 L 891 1244 L 886 1239 L 887 1002 L 889 978 L 889 935 Z M 257 718 L 275 721 L 291 733 L 296 746 L 294 757 L 306 764 L 309 769 L 311 781 L 324 779 L 335 786 L 337 784 L 349 782 L 359 787 L 367 796 L 378 795 L 385 798 L 394 809 L 396 818 L 394 834 L 387 843 L 402 850 L 408 860 L 408 867 L 404 872 L 388 873 L 375 876 L 355 887 L 345 889 L 323 888 L 299 882 L 290 882 L 281 886 L 269 888 L 231 885 L 229 888 L 230 895 L 228 902 L 225 906 L 218 908 L 213 908 L 206 905 L 203 900 L 203 888 L 199 885 L 159 886 L 156 890 L 150 953 L 148 958 L 147 975 L 144 984 L 144 994 L 138 1026 L 137 1053 L 141 1085 L 147 1108 L 164 1153 L 175 1190 L 180 1219 L 181 1257 L 184 1261 L 191 1264 L 240 1268 L 328 1267 L 336 1265 L 362 1264 L 368 1262 L 373 1267 L 370 1275 L 361 1283 L 328 1295 L 302 1298 L 226 1298 L 194 1295 L 176 1291 L 172 1293 L 171 1300 L 174 1305 L 180 1308 L 217 1313 L 291 1314 L 362 1310 L 364 1312 L 363 1315 L 350 1316 L 343 1320 L 334 1321 L 366 1321 L 368 1324 L 363 1326 L 295 1332 L 222 1332 L 173 1328 L 159 1323 L 152 1314 L 152 1307 L 161 1283 L 165 1264 L 165 1218 L 157 1178 L 133 1112 L 124 1076 L 124 1013 L 127 1002 L 127 993 L 130 985 L 130 976 L 137 935 L 138 915 L 140 911 L 141 871 L 137 866 L 134 854 L 124 846 L 121 836 L 125 826 L 132 820 L 129 807 L 130 797 L 139 786 L 150 782 L 157 782 L 168 770 L 183 766 L 189 753 L 199 745 L 204 743 L 222 745 L 230 732 L 238 725 L 245 721 Z M 149 853 L 149 861 L 151 865 L 157 868 L 166 868 L 177 860 L 173 858 L 164 859 L 153 853 Z M 350 847 L 348 839 L 345 835 L 334 847 L 327 851 L 319 851 L 300 840 L 295 842 L 285 842 L 281 839 L 278 839 L 274 852 L 268 858 L 261 861 L 254 861 L 247 859 L 238 853 L 236 855 L 236 862 L 245 872 L 255 876 L 266 876 L 278 872 L 285 868 L 293 860 L 297 861 L 303 867 L 312 872 L 329 873 L 339 869 L 344 865 L 349 857 Z M 1123 776 L 1127 760 L 1137 745 L 1144 739 L 1153 734 L 1161 732 L 1174 734 L 1179 724 L 1188 715 L 1197 711 L 1206 711 L 1216 714 L 1218 713 L 1223 701 L 1229 694 L 1236 690 L 1245 690 L 1254 684 L 1263 684 L 1274 692 L 1288 694 L 1302 706 L 1311 723 L 1312 736 L 1314 741 L 1331 740 L 1344 744 L 1358 732 L 1368 729 L 1380 729 L 1390 732 L 1400 739 L 1405 745 L 1415 749 L 1421 754 L 1425 761 L 1425 778 L 1436 783 L 1442 790 L 1443 803 L 1434 814 L 1423 817 L 1418 812 L 1420 807 L 1419 802 L 1413 799 L 1404 811 L 1396 817 L 1388 818 L 1379 817 L 1370 808 L 1367 797 L 1365 797 L 1353 807 L 1346 809 L 1332 807 L 1320 799 L 1315 810 L 1307 817 L 1294 817 L 1284 809 L 1280 801 L 1277 801 L 1271 816 L 1264 827 L 1256 835 L 1245 842 L 1234 845 L 1225 844 L 1218 841 L 1207 830 L 1198 838 L 1190 842 L 1174 845 L 1160 841 L 1154 835 L 1147 821 L 1127 803 L 1123 789 Z M 466 603 L 463 607 L 402 625 L 377 621 L 371 618 L 364 618 L 361 616 L 337 611 L 325 606 L 327 603 L 337 604 L 372 612 L 375 614 L 386 615 L 391 618 L 405 618 L 421 612 L 445 607 L 451 604 L 457 604 L 462 601 Z M 555 598 L 578 597 L 609 599 L 605 604 L 592 607 L 578 607 L 564 604 Z M 558 479 L 566 474 L 582 471 L 605 474 L 614 479 L 612 481 L 560 481 Z M 356 436 L 360 439 L 360 458 L 357 476 L 357 495 L 349 592 L 347 594 L 341 594 L 335 589 L 335 579 L 340 536 L 340 522 L 343 508 L 344 481 L 346 476 L 347 448 L 350 437 Z M 775 418 L 784 431 L 787 441 L 784 469 L 783 526 L 780 545 L 773 566 L 765 582 L 756 595 L 746 618 L 742 637 L 741 655 L 738 664 L 726 680 L 717 684 L 711 675 L 708 665 L 707 646 L 709 635 L 718 605 L 725 589 L 748 558 L 762 526 L 767 497 L 767 469 L 769 458 L 770 430 L 772 419 Z M 342 424 L 344 397 L 346 391 L 349 388 L 394 390 L 401 393 L 391 396 L 359 399 L 357 401 L 357 408 L 354 418 L 355 427 L 345 427 Z M 1089 373 L 1093 376 L 1092 404 L 1094 407 L 1109 402 L 1127 402 L 1148 409 L 1162 420 L 1164 424 L 1159 427 L 1142 416 L 1130 413 L 1118 412 L 1100 417 L 1101 419 L 1116 416 L 1124 416 L 1139 419 L 1152 426 L 1166 441 L 1171 450 L 1175 461 L 1178 486 L 1175 497 L 1169 507 L 1159 517 L 1146 525 L 1133 529 L 1102 529 L 1087 522 L 1085 523 L 1101 532 L 1134 534 L 1127 539 L 1114 542 L 1099 541 L 1085 535 L 1079 535 L 1077 583 L 1075 594 L 1053 632 L 1052 627 L 1055 617 L 1056 592 L 1058 586 L 1062 509 L 1064 503 L 1065 478 L 1072 429 L 1072 418 L 1075 409 L 1075 397 L 1078 387 L 1078 378 L 1081 374 Z M 1122 432 L 1118 432 L 1102 448 L 1100 452 L 1100 462 L 1098 464 L 1087 463 L 1085 465 L 1086 469 L 1082 475 L 1086 485 L 1095 496 L 1096 503 L 1099 505 L 1107 505 L 1115 502 L 1118 506 L 1118 512 L 1121 511 L 1121 505 L 1123 502 L 1138 506 L 1142 504 L 1144 496 L 1157 479 L 1157 476 L 1153 472 L 1154 465 L 1152 463 L 1141 464 L 1139 462 L 1140 451 Z M 336 362 L 343 354 L 348 353 L 435 353 L 439 354 L 444 360 L 443 366 L 441 368 L 438 363 L 434 362 L 430 369 L 427 369 L 425 365 L 421 363 L 414 369 L 406 360 L 403 361 L 401 366 L 398 368 L 390 360 L 385 363 L 383 368 L 381 368 L 376 361 L 372 361 L 367 368 L 365 368 L 362 363 L 358 362 L 352 370 L 345 361 L 338 368 Z M 1073 362 L 1072 356 L 1075 346 L 1076 330 L 1080 326 L 1119 326 L 1122 328 L 1104 332 L 1089 333 L 1086 344 L 1086 365 L 1084 367 L 1077 366 Z M 820 322 L 840 323 L 855 330 L 863 337 L 873 339 L 879 348 L 884 375 L 882 397 L 872 414 L 852 429 L 831 435 L 809 432 L 791 422 L 778 408 L 773 398 L 771 386 L 773 355 L 777 343 L 781 339 L 788 339 L 806 326 Z M 794 413 L 797 418 L 812 425 L 843 425 L 857 418 L 858 415 L 861 414 L 859 413 L 843 423 L 822 424 L 812 423 Z M 826 338 L 819 347 L 812 349 L 812 362 L 810 366 L 800 362 L 794 364 L 792 369 L 794 381 L 800 387 L 805 389 L 804 398 L 811 399 L 819 394 L 822 394 L 825 397 L 826 405 L 827 396 L 829 394 L 837 398 L 847 398 L 848 394 L 846 390 L 856 384 L 859 380 L 857 364 L 850 363 L 840 367 L 840 351 L 836 349 Z M 537 320 L 540 317 L 582 317 L 583 318 L 580 322 L 555 323 L 550 331 L 550 345 L 557 349 L 586 351 L 586 355 L 578 357 L 537 359 L 533 355 L 533 342 Z M 784 331 L 794 322 L 805 316 L 819 312 L 834 312 L 857 320 L 869 332 L 867 334 L 849 323 L 830 319 L 819 319 L 806 323 L 788 334 Z M 1075 292 L 1081 288 L 1151 288 L 1156 292 L 1156 298 L 1154 301 L 1145 299 L 1139 303 L 1134 296 L 1130 296 L 1124 303 L 1118 296 L 1114 296 L 1107 304 L 1105 299 L 1102 296 L 1099 296 L 1094 305 L 1088 299 L 1086 299 L 1080 305 L 1075 296 Z M 536 286 L 540 282 L 615 281 L 623 283 L 627 287 L 627 292 L 623 294 L 619 291 L 616 293 L 613 299 L 607 290 L 603 291 L 598 296 L 592 289 L 589 290 L 585 296 L 582 296 L 581 293 L 575 289 L 568 296 L 563 291 L 560 291 L 554 297 L 547 291 L 540 297 L 536 292 Z M 781 242 L 783 240 L 789 240 L 796 243 L 812 244 L 813 246 L 804 249 L 785 250 L 782 247 Z M 783 182 L 786 178 L 790 177 L 858 177 L 868 179 L 871 184 L 869 186 L 862 185 L 857 190 L 852 185 L 848 185 L 843 189 L 836 184 L 829 190 L 824 185 L 818 185 L 816 189 L 812 189 L 809 185 L 804 185 L 800 189 L 791 185 L 787 189 Z" fill="#000000" fill-rule="evenodd" clip-rule="evenodd"/></svg>',
  team: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1536 1536" width="20" height="20"><defs><mask id="people-cutout" maskUnits="userSpaceOnUse" x="0" y="0" width="1536" height="1536"><rect width="1536" height="1536" fill="#ffffff"/><circle cx="1120" cy="1120" r="416" fill="#000000"/></mask></defs><g fill="#212121" mask="url(#people-cutout)"><circle cx="352" cy="416" r="160"/><circle cx="768" cy="384" r="192"/><circle cx="1184" cy="416" r="160"/><path d=" M288 640 H472 C436 676 416 721 416 768 V960 C416 1055 426 1125 448 1216 H352 C228 1216 128 1116 128 992 V800 C128 712 200 640 288 640 Z "/><path d=" M640 640 H896 C984 640 1056 712 1056 800 V1088 C1056 1229 941 1344 800 1344 H736 C595 1344 480 1229 480 1088 V800 C480 712 552 640 640 640 Z "/><path d=" M1064 640 H1248 C1336 640 1408 712 1408 800 V992 C1408 1116 1308 1216 1184 1216 H1088 C1110 1125 1120 1055 1120 960 V768 C1120 721 1100 676 1064 640 Z "/></g><circle cx="1120" cy="1120" r="352" fill="#212121"/><path d="M1120 928V1312 M928 1120H1312" fill="none" stroke="#ffffff" stroke-width="64" stroke-linecap="round"/></svg>',
  user: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1536 1536" width="20" height="20"><circle cx="768" cy="448" r="256" fill="none" stroke="currentColor" stroke-width="128"/><path d="M256 1344 V1088 C256 1017.3 313.3 960 384 960 H1152 C1222.7 960 1280 1017.3 1280 1088 V1344" fill="none" stroke="currentColor" stroke-width="128" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  walletLg: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><path d="M15.5 14.5h2.5"/></svg>',
  docLg: '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5A1.5 1.5 0 0 1 7 3.5Z"/><path d="M14 3.5V8h4"/><path d="M9 12h6M9 15.5h6"/></svg>',
  // Generic receipt glyph; the account statement uses its original extracted artwork below.
  receiptLg: '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3.5h10v14.3l-1.3-.9-1.4.9-1.3-.9-1.4.9-1.3-.9-1.4.9-1.3-.9-1.3.9V3.5Z"/><path d="M9 7.3h5M9 10h5"/><circle cx="16.3" cy="15.3" r="2.7"/><path d="M16.3 14v2.6M15 15.3h2.6"/></svg>',
  clock: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12.5" r="8"/><path d="M12 8.5v4l3 2"/></svg>',
  copy: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="8.5" y="8.5" width="11" height="11" rx="2"/><path d="M15 8.5V6A1.5 1.5 0 0 0 13.5 4.5H6A1.5 1.5 0 0 0 4.5 6v7.5A1.5 1.5 0 0 0 6 15h2.5"/></svg>',
  share: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="6" r="2.3"/><circle cx="6" cy="12" r="2.3"/><circle cx="18" cy="18" r="2.3"/><path d="M8.1 10.8 15.9 7.2M8.1 13.2l7.8 3.6"/></svg>',
  shield: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v6c0 4.6-3 7.6-7 9-4-1.4-7-4.4-7-9V6l7-3Z"/><path d="M9 12l2 2 4-4"/></svg>',
  doc: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5A1.5 1.5 0 0 1 7 3.5Z"/><path d="M14 3.5V8h4"/><path d="M9 12h6M9 15.5h6"/></svg>',
  headset: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4.5" height="6" rx="1.5"/><rect x="16.5" y="13" width="4.5" height="6" rx="1.5"/><path d="M20 19v.5A3.5 3.5 0 0 1 16.5 23H13"/></svg>',
  download: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="M8 11.5 12 15.5 16 11.5"/><path d="M5 18.5h14"/></svg>',
  downloadApp: '<svg width="34" height="34" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><circle cx="50" cy="50" r="46" stroke="currentColor" stroke-width="3.7"/><path d="M50 24v32m0 0 13-13M50 56 37 43" stroke="currentColor" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/><path d="M28 49 33 67c.7 2.4 2.7 4 5.2 4h23.6c2.5 0 4.5-1.6 5.2-4L72 49" stroke="currentColor" stroke-width="4.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  logout: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h3"/><path d="M14.5 8.5 19 12l-4.5 3.5"/><path d="M19 12H9.5"/></svg>',
  people2: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M3.5 20a5.5 5.5 0 0 1 11 0"/><circle cx="17" cy="9" r="2.4"/><path d="M14.8 14a5 5 0 0 1 6.7 4.7"/></svg>',
  link: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9 15l6-6"/><path d="M8 17.5 5.5 15A4 4 0 0 1 11 9.5"/><path d="M16 6.5 18.5 9A4 4 0 0 1 13 14.5"/></svg>',
  trash: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2m-9 0 1 12a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-12"/></svg>',
  eye: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.2A11.4 11.4 0 0 1 12 5c7 0 11 7 11 7a17.5 17.5 0 0 1-3.1 3.9M6.7 6.7C3.6 8.5 1 12 1 12s4 7 11 7a10.6 10.6 0 0 0 4.3-.9"/><path d="M9.5 9.8A3 3 0 0 0 12 15a3 3 0 0 0 2.2-.97"/></svg>',
  x: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  check: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  // 3 new icons for the manual-pay code screen's per-section timeline
  // (owner: "use the same svg just as the last 3rd photo, it has proper
  // svgs" -- that screenshot has no extractable source, drawn to visually
  // match it in this app's own stroke-icon style rather than copied).
  refresh: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v5.5h5.5"/><path d="M20 20v-5.5h-5.5"/><path d="M5.2 9.5A8 8 0 0 1 19 8.2"/><path d="M18.8 14.5A8 8 0 0 1 5 15.8"/></svg>',
  idCard: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2"/><path d="M6 16c.5-1.6 1.9-2.4 3-2.4s2.5.8 3 2.4"/><path d="M14 9.5h4.5M14 13h4.5"/></svg>',
  bulb: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 18h5"/><path d="M10.3 21h3.4"/><path d="M12 3a6 6 0 0 0-3.3 11c.6.4.9.9.9 1.6v.4h4.8v-.4c0-.7.3-1.2.9-1.6A6 6 0 0 0 12 3Z"/></svg>',
};

// Exact member-supplied action and navigation silhouettes. Their raster
// originals are kept as transparent masks so currentColor controls the tint.
var SUPPLIED_MEMBER_ICON_ASSETS = {
  accountGift: 'data:image/png;base64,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',
  deposit: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAAA+CAYAAACIll2bAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAHdElNRQfqCRcFFgXR7BygAAAK7klEQVR42s2cacxcZRXHfzPzvqUsLbSURaQiSwkUQqEBRKAiRRAkgKASa0CIGBMUhIgYcYGg0YAa2UwkUYwEDH5Ao1TCJqCgQIgoxSBdsMhWS9ksS0vbmfn74TzHe+b2zjv3ztyCJ7m58965z3L+z3nO9px5G5JI1AS6wEHAV4FxqpFSm8XAxcAbQCM9j9RMVzv3fBtgF2APYCdge2BrYCy9+ybwMrACeCpdK3N9tNK9U3HufakRAGqlji9NDI5CeyegHHQHhvD3OHAAcCRwKLAPsCOwZYn+1yWwlgB/Ae4FHgJezYE1MlBjBc9WJSY6ZCtShoRJzKvAa+FZHpg9gVOBjwFzUps8dfsPQwPYDJOynRLAFwLPALcBvwDuD+A0B/Q3gCvJr1a6nyKjjqqRv79U0tTUVzP0f5Ck6yW9lmvXTldHUrfkWN10edtu7rvfSzopjN2U1Ah/l76aBZi9GFaqEtbp/gqZ/ukCuwI/Tav6aWBKWt1uatNKV7PCmI10eVsfq5M+HwX8BrgTODw3ViWKAEUG11CsYMvQS2QivQdwH3AWti06YaJVACnLSyv17wtwNKafrsCMQFW1UQjQy5gEDEtuWQQcBuwMrA/A1AlKEblkNRMgY8D5wB+AQ6qCVLTF/kOvkh0WIIBt30Zgisglqo0ZhLuAMxJIpSS4CKB1ZHpoGPp3+LzDOwRMpAYmRR1gK+DnwNewLei6rBRAbqZF7zapMhHolaAd3mFwIrUSKF3gO8C30ucJJanZ5+9VFQFyf0eYknbavgbGOtgWqcM7djA6wDeBi8i2WymAHMkXcn+XpbcCQGPA9DQBt17DUCv1VdlE96EGmQL/LnAaEyjuvCftTKxkOFoTANoMmEHmq0Am0oPIt/ubwM2YVZ0OfJzqMWI/kFyd/Bh4AniEAq97rE8HK0NHZcgZcifRwToDmAnsD5yJ6SSV6NffWYX5UB1gGnBsupfpYxC5FG0F/AyYR0GA7Xuymfu8gt44qgxADuza0NefgV9i2YEjsADWvd5B5Ap1KiaBU8g84rrIA9r9sADdLVsPigqTaZO57M5ElQnFviIILSzyPo8sHOjXPgaZU3LPtiBTsnUB5dvqXOBgcmpgLKF3PiZqzuAcMierjCi7jjkUuAPzxt2bfR5LoazGwo6lWDokr4/8b+/rGSxMeCv9vQb4G3AgMCnXZhRyiZ4EfBs4rudbSadXjNqr0jpJu6ToeFzSQwXZAv/clXSDpKMkbV0QXY9L2k/SpZJeKOhnFPJ+jlXIbvjA56UX2pLWjzhoO4EiSc9LmpfGaEiaKenVAEac2NOSjskB0ghXHqzdJd1ZI0jtdL89jumTQNJZCZxRB/SBlkuaq95c03W5/j0H9LykfcK7LVkOx9v5PJvpGkvPtpB0b00geY5pgyx3haSWD+wTOVlZQqs9xCAb0n2RpFmB4YakawoYcYBOVbaF8pKyhaRpOaAIIO0m6cXA4CjkPF8RAfLLBzxS2f6uApKDc5+kHQMzkyXd2AccSXpAmWTELbWNpKsk/UPSPyX9WtJefUC6bIj5FlHMim6poIPyIM2VbZGyg/o7C9WrXLeRdGsOwHybr6t3G3qa9tqCcR5P/TuILp0Hh/5GlSKXxHkqSLm2k+n/K/Bh4O/J7Lb7mEj3UVrADVgo4LmkdwELgY+EfvPmFcx5zJvcGcCJZIFqF9gAzAaOT6Z9nMyxfRJ4LsxpFHJn8QP08SHaieFlmGv/J7KzqTw4ngy7Cgsr2unZLMwfOrwPOBGgNQXPtsX8sny+Wti5XQfLUnqU/wrwbE0AOR0M/WMxl4oVwAnAjdjK+XNHuQlcguVWxrFVnosFmLuSpTyLyJ3QzXPPwLIJq7EzsnwO+/3A/ACmfz89B/Kw5O33ArYcdOzh+iAqWtclHUnnpu8npft8SatK6i7//kvqtaQ+5oXh3Q2qzyEso4Mk89dmlzkb8gk3JF2dGq+VdFoOnFMkvV4SnPjOrepV0tExPEfSytDGndm8Iq7DxOepI+nosgdo0Wk7VdJh6vVbPqPqTqYz9ZakQ3L9RVM+U9LFkp7ITT6GJ3WT97mg8kljwXVBbuJVV0kyx9J9p7EATvSkt5K0QOZnOY3q9wya1xcGRcKusKYDJ9GbzZsKfA/4AZlFqxpZe6phP8zqHUhmCVuhzxaWzLoJ+CCwAHMP3GBsKpocqzsmYmBPYBHwGOYbTQLel557B6NYD09bvJEAv5qsUsOtl7/juaHpwOXAZ6kn7VE0nwvKKuiZyqxTkSjWKdaStExmxWaqVyflQwwkXbIJ53L2IAly52wGltTemd5TyTpXDbKEnSfNXsJKWm7EChHinOIRzs1YOU3ls/cJ5tEAPlWWwdVYCOH6wB23Uambu3xinvadAZyO6affYgcA8R0H7HLMSfUU8qjkwK8axKRPZgOWOvVndVFzgitfqXEicAsWhjgTDtIiLOc9bEVKnmcwoXhurEQDV4yLsQC2LoC62EnCErLAcz1WEXI+vTlqYYu0P/AJ4FqyEwlvtxzYtyaA/MjpmTIAOS0KgNUxgS6mO5bkvl+RAIrk+q6L1TLmvwM7ZKyDHODHgbVlTznBlHQd+9y3wRhW1drC3IZxsgD59fSuH++48nZXID8/UU8dQKSHofwxMNhKP5F7Niy57phNdna/IfX7L+BHZNvLj4ndSV0Y5uBgT8N8Ml+AYcmtYxc7oioNUAurG7qnJoCcTgifndkG8A2scnUZ5lm3MR14JvAAvY5jA6sccws3igrw8RcDj9qTcvGWx0TzVK0adSLyKtXj1T9hP0V22jFbKUccnMVGcBg9rTtqbObtL3O+ywLkXuy4pIcDc3V4q09L2jsshOeZY6AaF6oR3kPS53P9jbJgnl2Y4+NVKU5oYnriOkqUrpUg3+vvwRxBz1i6YvYtFC93Jv29c4ArKX9EPhF5lvQOzGKbe1NSgqIUTZX0ZEK7jvgn9nGTpA/Jtla/eUyVdJyk3+VWf1Tp8RzT/CCtpXVQXhednTquKx+TB3qZpFskHRDG/qik22SLE9vVoQ+dj1uUneAyDEDeeHNJj/RhblhyvRYZPk2Z5F5Z8G5d43ZkaWRfkP8BVNUkunlfC3yZLLlVV4Dokbgf56wL/b9J5i/Fd0cl13U/xMpresrwhvEZPB1xL6Yga/nZUQ6omDVw8kLOOlMsnh55BCvo3ChKGJQPmogJ/1nSXViAWVcuBjKrtJysXnJ3ytc4liG3Wq9hadxHKSjiHBYgQme7AX8kS6bVBdKmpJhDX4DVURbuhFHE1bfacuwHcqupf7vlk2l1geN65ysTgTMqQJBJzIMJpNdrBik6iXVtK48tLwW+z4CTkVG2WCQHZT52NLM9/YsW3imK2/8i4LIATl8Q6gIogjQHS7LvS4WfHW1C8tBkDMslnQNcT2axBp571UW+QoswSfK9XXddc9U5+c+hHgOOSeAMlJxNAVAE6UXMOnwOM9NvN1Ce6Hepvgar9H+QqjqyYqhRNbBF0nsl/URZabDHPnWXsxSFKndLOkIbx5Klrzp1UBHF1ToI+CJwMr3/PCD+9ADK6SuFuzuOcTfcjx1f/4re37JVZnZTAxQZj3noTwKnsPEJRWS6TJ+RXgBuxwzE3aGPkdyOtwOgfkBNxqRqPlZWNxvYLj0fRB3MMV2KxVH3YLWUq8I7pRXx/wtAEShX2JG2w+KtWcC7sbhra+w0o41lEF7GijWfwipbn6W3uDRWgtTC2H8BWhvIzDQWPKQAAAAedEVYdGljYzpjb3B5cmlnaHQAR29vZ2xlIEluYy4gMjAxNqwLMzgAAAAUdEVYdGljYzpkZXNjcmlwdGlvbgBzUkdCupBzBwAAAABJRU5ErkJggg==',
  withdraw: 'data:image/png;base64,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',
  invite: 'data:image/png;base64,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',
  support: 'data:image/png;base64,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',
  navHome: 'data:image/png;base64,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',
  navNetwork: 'data:image/png;base64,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',
  navAccount: 'data:image/png;base64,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',
  navAssets: 'data:image/png;base64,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',
  accountWallet: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAAA7CAYAAADYW8woAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAHdElNRQfqCRcJCjkR7sQeAAAK3UlEQVR42t2baayU1RnHfzN35LJIARWpYkWk1CpYhIJcFr2Utpb6gZiWWJvuTVMbG9MlaehCMF3tB2uTNtotNWnpZqppqgUtbdrKqmDZFCmLUhGrsqiAstzLzOmH//Pwnjl3Nq6X4V6e5M078855z/ue//k/6zmTCyFwBkgeyNnnEhAPagBwOXAO8ArwFHDE7inV67hwukfWTclFRykZaAswCpgCzLDj7cBA4CiwAfg+8Ge7vyZDcn2EQTEgga4zfz4wEbgWmGmfB1vbHNAJ7EMsarV7Pg/cTR0m9WaAcvbyAMXkt0HAeMSOaxBbRiZtngMeBVYAK4H/ASOA24AbgIMG6MZaIPUmFYsBcTviwBSAtwJtNqhpwFikTs6Sl5H6LDdQ1tm1uP8XgI8BfwemAh82gHJUkdMJUCW1KUa/XUhmR2YCVwJnR4Acs8GtBJYBaxFrYiYUyFQsGKCvAUsNoGtsUopUsUfNVrHY26RqM9RAuMZAmQIMjwApATuR2iwDVgNbgY6ojxY7HBCXYcA7EPuuBSYhe3TInrOVKmp2qhmUqk38Aq3A24DpBkobMDpqD7AXWINUZgXwJPBq0n8/Azs++iPPNQNoNxAuTvouIUN+tQFUUc16GqDU/cZ2JGcATCZjyTgDylnyGvBEBMhaZDdiOcvaH7dzhw38UhvsLAP9MgPPJX6XPBnD2oFF1Qb0RgGqZEdiap+L6OzeZiKiuwNyHNgCrEJq8xjwtF2P39HbBqQ+AOcB7yRTm/FITWOJJyeP1C9+dxBzB6DgsYsd6o4NqmVHBiJWuNpMBS5K2uxGzFhmwDwJHE76LxggsUoOQjZqpvU9GbiActXwCYonrprEMdJ04HEq2KFGGFTLjhQQtd0jTEd2xdUgBxwA1iOVWYZc8d6k/1htSkhtCsiVT0Nq0waMSd45VZvYxjQinfbsNgOoC6CVGFQvar0AqY3bkYlodmP3uwW53+XIyD5Ldfcby0ikNu3W93jrO5YYkFoMSSVEh096Eand/cA86jDIH1ikXA8HIxc5Hen6ZODNyYPd/S5HarMN6bRLCzKYzhC3MW8CrkJq4+53eDKwVG1aaEwqARIDug940SZhErKNr5DYIWdQLuq0H1KTNpvJaUiNctHD9iO1WY6YssGunegXUdfdrksr8i7TrO+pwCWUq4azthE7Uguc9L4O5M6d2f8yUFYjEswCHrEJOPHOBTJajQQ+B7wfGdr+lIfxG6POH6c8jK/0gu5+R5HZqJkoPumftE/VplGWVJMcMvw7kWdchmzgzgh8UH62FpiNVPqRtKOC3TAR6eFou34YxSP7gc1IfbYhCoLSgDioi9WgiKLUdrLMelgCXpFytUkZ1B0J1s++CJCNKI7qQJoxgcysuAP5r32fEY0lQzqEMAz4GzKOu4E7bADzkGoNRjPeSvfo3mzpRPavxd67FhtL1nYQ8qwTDNATdqgAfMLA2Q9cBwwB/oKCvIC80nG6ehzqPNhn4mS9zRsVj6OCDb4aIz15HWjvOhyZl3vIPBwF4D12w6+AXcB/DJw1wEIU2datvCVyOpiWToQbe78eJ70+lhIqo3wLpSkLgb8Cz/s9BQMDYDtSq4uQXt6I4peGard9VHKIAJuRgb4U+BBwp427WACeQS79OjJjudjAcVd9shFqMwfoTJkEvBcFsntQUWwDCilmI9OxE3gIORy3TXlkex8AvojiMnCWhRBuDpJSCKHTPn87hEAIocXOvfHI2XlYCGGRvfexEMKLNo6DIYQtdv1wCOGlEELRjttDCP3s/oKdF1jb++L+8yjyPUC5nemtjEmZMwC4D/goMB/lbm8xJvVD4cbHUTA6FgWpPwK+CtxVoc+MOS6G4KpoBkII4Tu9nEEtyaxfn7BhUQjhUAjhcvueT8632n0fiPpcaNfWhRBanUV55MJXV0Svd4oHo63AzcAfgSVkud5Y4CNo7WsLWdEsTl1+DGwCbq3AoMtQJgGQc1VabuferlrxQEYjj7s4uT7OPi+1754gewTvY1xqbYckYx+InFYZQL5EclaFF8o3eDRbnBmHq1w/Vuf+IygOrDTmdjsHD6J2obylkpQaPJolbgaeR6sSVye/77TzlXZOy6zOtCkordif9Ou/DQNKns0XUYL3rqgj0DrUqOjGFrKF/1ay9aTjwA7qz1pPAZS3gT0IfBbZlF12fT2a7PkoAT9KxnB/12nAHODrdLW7RaS+44AVccFsJeUZNihHu9EGXkRF8XmI1vej/Myz8Z+jCkAzI+/bbKCLgZtQRFwCvgT8A/g9cAtiihNhFjLsm9DafCrHERFmOkA+mHUoer4kanw98hT7DJzfoDTkJRRvzEFr3EPRtpInaE4e5jnWDmAu8AdU/Peaz8UGxg0oJlpl73wFirjXo4k/gGxQnIj7+8+AbH3Iq4QboxfAkH8KVeK2I/UaiFTvVbu21drEFcVmiIO0EjF9ATLQ01H5YgHyRj9BmxbakM26BZV3d1CZ7W4mJgEj01WNI8n3gwbEkujmJUiv9yGanoPo+Lq1aWYs5SDtAb5rRyqPAV+hPFNws1AiM+IO1GbEwAuBKSlAueR8hc2I13MHoZrJMWQgc8jiTwTuTe5tJkjxgOMifdwmJO1S5jh4zxrgc4H2Qo2HggLIAUi/fXnHyyP9rN09yKVuSB7UTEmXuOPv1Lmeipeb5wJXVQPI0Z+NjPRqZMQDYtJR66iACv3jkB1ayekvy4aTvJ5KDGCox6BHURz0T7JtJfGKQRHVUiYj3T2ZF+ltEqcwE+zzmkKdxmOQ9R+HXPkDKMjai/KgdmTEBwJ/Su7ta+JaMwMV+/cCi+rlUJ6KdCAP10Gmy0ftcFb1VWBS8dxsPrC5GoNcTR5CaBZRhDnCOhgO/Bv4Jdk+wRV2T1+tX/uYX0Cx0oNAvh5Am9D6dbxJ+xv2fVB0vYhWKeN7+5r4xK40cFqwZLUWQMfIVh5T2cuZKa5iJWp4sVgatS19lTk1x9EIQPUG3shGg1DlWqy6Lt1diW00/okrFk35r0a9yPRkB9UMI+/7hupKTwD0aRQbeR3FGRCf83Td2uJtf4iKdb4vZw7wPrLdX9VKvLkK/eaq/BZ/9r1Ld6K69Il1+J4EyBO+McAPUBBZadNSLXEADhhARbST5C60BOyZek/LcRv3HgOo5jt3FyCn53No00Mb5Tsp4r8V+Oe4fl2Mzj+LQD8E/BYlioejZ3k2nn4uRtcqHcWoXSm6txP4aTKWUwJQB1rPPtndH5XEbc9C4JsRCKfaO9a0eT1F4WqDGEqW+FWStG7j13zGQ4Xfah2NLlE1vFRVL1mtJ63AB9GOCpBNORtl9vcidoGqjzfZoH0tKg/8Du0uiRlYzZY1wqYeZ1u9SLqauJE+H3mDEWS2oAV4GBXZZiOP9AXgdjLD7CBsM4BST3K6im5VAfIZ9L8W+d8Wqy3h+AB3o92rg8iWeFtQUe0zaBXkCFoSephyA9qJyptQvvO02eKTM8C+e9H+xA4z/wKq9AO82wb9OvUN8PYq139BtmH8ZepvGz4d4rv9B9iYYwxykG0kd6aMQ9nsEODXwNeQ/agllYxdulGgWr2oN5RGzkWrIZ9CYcZMVMXIA6X4vxoO0pdR8IeB8zSZSnVnI2dvTGLjTZ1j0F+rQMtDd0RYdPkzi9/4SbTw5n9BONPlGeB7qABY8b8asTh65yEDPCIC6UwBKw4p9qDlrb1UcEr/B7AB85UrLUo1AAAAHnRFWHRpY2M6Y29weXJpZ2h0AEdvb2dsZSBJbmMuIDIwMTasCzM4AAAAFHRFWHRpY2M6ZGVzY3JpcHRpb24Ac1JHQrqQcwcAAAAASUVORK5CYII=',
  accountSecurity: 'data:image/png;base64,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',
  accountAbout: 'data:image/png;base64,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',
  // Original receipt-and-dollar artwork, traced from its foreground alpha.
  // True transparent SVG background removes the faint square without changing
  // the design. Use the same 34px supplied-icon mask as the other account rows.
  accountStatement: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA3MiA3MiI+PHBhdGggZmlsbD0id2hpdGUiIGZpbGwtcnVsZT0iZXZlbm9kZCIgZD0iTTUzLjI1MCwzMi44NzUgTDUyLjYyNSwzMy4xMjUgTDUyLjEyNSwzMy42MjUgTDUyLjAwMCwzNC4xMjUgTDUxLjUwMCwzNC44NzUgTDUwLjUwMCwzNS42MjUgTDQ5LjUwMCwzNi42MjUgTDQ5LjAwMCwzNy4zNzUgTDQ4LjUwMCwzOC44NzUgTDQ4LjUwMCw0MC41MDAgTDQ5LjEyNSw0Mi4zNzUgTDUwLjUwMCw0My44NzUgTDUxLjEyNSw0NC4xMjUgTDUxLjc1MCw0NC42MjUgTDUyLjI1MCw0NC43NTAgTDU0LjAwMCw0NS43NTAgTDU0LjI1MCw0NS43NTAgTDU0Ljg3NSw0Ni4zNzUgTDU0Ljg3NSw0Ni44NzUgTDU0LjI1MCw0Ny42MjUgTDU0LjAwMCw0Ny43NTAgTDUzLjM3NSw0Ny43NTAgTDUzLjI1MCw0Ny44NzUgTDUzLjAwMCw0Ny43NTAgTDUxLjI1MCw0Ny43NTAgTDUxLjEyNSw0Ny44NzUgTDUwLjYyNSw0Ny44NzUgTDQ5Ljc1MCw0OC41MDAgTDQ5LjI1MCw0OS4zNzUgTDQ5LjI1MCw1MC4yNTAgTDQ5Ljc1MCw1MS4wMDAgTDUwLjM3NSw1MS42MjUgTDUxLjUwMCw1Mi4wMDAgTDUxLjg3NSw1Mi41MDAgTDUzLjEyNSw1My42MjUgTDUzLjg3NSw1My43NTAgTDU0Ljc1MCw1My4zNzUgTDU1LjM3NSw1Mi43NTAgTDU2LjAwMCw1MS41MDAgTDU3LjM3NSw1MC41MDAgTDU4LjI1MCw0OS4zNzUgTDU4Ljg3NSw0OC4xMjUgTDU5LjAwMCw0Ni4yNTAgTDU4Ljg3NSw0Ni4xMjUgTDU4Ljg3NSw0NS41MDAgTDU4LjYyNSw0NC42MjUgTDU3Ljg3NSw0My41MDAgTDU3LjI1MCw0Mi44NzUgTDU2LjI1MCw0Mi4xMjUgTDU1Ljc1MCw0Mi4wMDAgTDU0Ljc1MCw0MS4zNzUgTDUzLjI1MCw0MC43NTAgTDUyLjc1MCw0MC4xMjUgTDUyLjYyNSwzOS41MDAgTDUzLjEyNSwzOC44NzUgTDUzLjM3NSwzOC43NTAgTDU2LjUwMCwzOC43NTAgTDU3LjI1MCwzOC4zNzUgTDU3Ljc1MCwzNy44NzUgTDU4LjEyNSwzNy4xMjUgTDU4LjAwMCwzNS44NzUgTDU3LjUwMCwzNS4xMjUgTDU2LjYyNSwzNC44NzUgTDU2LjI1MCwzNC42MjUgTDU1LjI1MCwzMy41MDAgTDU0LjM3NSwzMi44NzUgWiBNNTIuNjI1LDI5LjEyNSBMNTQuODc1LDI5LjEyNSBMNTUuMDAwLDI5LjI1MCBMNTYuMjUwLDI5LjM3NSBMNTYuMzc1LDI5LjUwMCBMNTkuMDAwLDMwLjEyNSBMNTkuNTAwLDMwLjUwMCBMNjAuNzUwLDMxLjAwMCBMNjEuNTAwLDMxLjYyNSBMNjIuMjUwLDMyLjAwMCBMNjMuMjUwLDMyLjg3NSBMNjQuODc1LDM0LjYyNSBMNjUuMzc1LDM1LjUwMCBMNjUuNzUwLDM1Ljg3NSBMNjYuMzc1LDM3LjI1MCBMNjYuNzUwLDM3Ljc1MCBMNjcuMTI1LDM4Ljg3NSBMNjcuMTI1LDM5LjI1MCBMNjcuMzc1LDM5Ljc1MCBMNjcuMzc1LDQwLjI1MCBMNjcuNjI1LDQwLjc1MCBMNjcuNzUwLDQyLjUwMCBMNjcuODc1LDQyLjYyNSBMNjcuNzUwLDQ1LjEyNSBMNjcuNjI1LDQ1LjI1MCBMNjcuNTAwLDQ2LjI1MCBMNjcuMjUwLDQ2Ljc1MCBMNjYuODc1LDQ4LjM3NSBMNjYuMTI1LDQ5LjYyNSBMNjUuODc1LDUwLjM3NSBMNjQuNjI1LDUyLjEyNSBMNjIuNzUwLDU0LjAwMCBMNjEuMjUwLDU1LjEyNSBMNjAuNjI1LDU1LjM3NSBMNjAuMjUwLDU1Ljc1MCBMNTguNzUwLDU2LjI1MCBMNTcuODc1LDU2Ljc1MCBMNTcuNTAwLDU2Ljc1MCBMNTYuODc1LDU3LjAwMCBMNTYuMTI1LDU3LjAwMCBMNTYuMDAwLDU3LjEyNSBMNTUuMTI1LDU3LjEyNSBMNTUuMDAwLDU3LjI1MCBMNTIuNTAwLDU3LjI1MCBMNTIuMzc1LDU3LjEyNSBMNTEuNTAwLDU3LjEyNSBMNTEuMzc1LDU3LjAwMCBMNTAuMDAwLDU2Ljg3NSBMNDcuMjUwLDU1Ljc1MCBMNDYuNjI1LDU1LjI1MCBMNDUuNjI1LDU0Ljc1MCBMNDUuMDAwLDU0LjEyNSBMNDQuNTAwLDUzLjg3NSBMNDMuMjUwLDUyLjYyNSBMNDIuNzUwLDUxLjg3NSBMNDIuMTI1LDUxLjI1MCBMNDEuODc1LDUwLjYyNSBMNDEuMDAwLDQ5LjM3NSBMNDAuNTAwLDQ3Ljc1MCBMNDAuMTI1LDQ3LjEyNSBMNDAuMDAwLDQ2LjEyNSBMMzkuODc1LDQ2LjAwMCBMMzkuODc1LDQ1LjEyNSBMMzkuNzUwLDQ1LjAwMCBMMzkuNzUwLDQxLjUwMCBMMzkuODc1LDQxLjM3NSBMNDAuMDAwLDM5Ljc1MCBMNDEuMjUwLDM2LjYyNSBMNDEuNjI1LDM2LjI1MCBMNDEuODc1LDM1LjYyNSBMNDMuMDAwLDM0LjEyNSBMNDQuMzc1LDMyLjc1MCBMNDYuNTAwLDMxLjEyNSBMNDguNzUwLDMwLjAwMCBMNDkuMTI1LDMwLjAwMCBMNDkuNjI1LDI5Ljc1MCBMNTAuMTI1LDI5Ljc1MCBMNTAuNjI1LDI5LjUwMCBMNTEuMTI1LDI5LjUwMCBMNTEuNzUwLDI5LjI1MCBMNTIuNTAwLDI5LjI1MCBaIE0xOS4zNzUsMjcuMTI1IEwxOS4zNzUsMjcuNjI1IEwxOS43NTAsMjguNTAwIEwyMC4zNzUsMjkuMTI1IEwyMS4yNTAsMjkuNTAwIEwzOC42MjUsMjkuNTAwIEwzOS4zNzUsMjkuMjUwIEw0MC4zNzUsMjguMjUwIEw0MC41MDAsMjcuODc1IEw0MC41MDAsMjcuMDAwIEw0MC4wMDAsMjYuMTI1IEwzOS4yNTAsMjUuNTAwIEwzOC4zNzUsMjUuMjUwIEwzNy43NTAsMjUuMjUwIEwzNy42MjUsMjUuMzc1IEwyMi4yNTAsMjUuMzc1IEwyMi4xMjUsMjUuMjUwIEwyMS41MDAsMjUuMjUwIEwyMC41MDAsMjUuNjI1IEwxOS42MjUsMjYuNTAwIFogTTQ0Ljg3NSwxOC41MDAgTDQ1LjAwMCwxOS43NTAgTDQ1Ljg3NSwyMC43NTAgTDQ2LjUwMCwyMS4wMDAgTDUwLjAwMCwyMS4wMDAgTDUwLjYyNSwyMC43NTAgTDUxLjYyNSwxOS41MDAgTDUxLjYyNSwxOC41MDAgTDUxLjM3NSwxOC4wMDAgTDUwLjUwMCwxNy4xMjUgTDUwLjI1MCwxNy4wMDAgTDQ5LjYyNSwxNy4wMDAgTDQ5LjUwMCwxNi44NzUgTDQ4LjYyNSwxNi44NzUgTDQ4LjUwMCwxNy4wMDAgTDQ4LjEyNSwxNy4wMDAgTDQ4LjAwMCwxNi44NzUgTDQ2Ljc1MCwxNi44NzUgTDQ2LjYyNSwxNy4wMDAgTDQ2LjI1MCwxNy4wMDAgTDQ1LjM3NSwxNy42MjUgWiBNMTkuMzc1LDE4LjYyNSBMMTkuMzc1LDE5LjI1MCBMMTkuODc1LDIwLjI1MCBMMjAuMzc1LDIwLjc1MCBMMjEuMTI1LDIxLjAwMCBMMzguNzUwLDIxLjAwMCBMMzkuNTAwLDIwLjc1MCBMNDAuMTI1LDIwLjEyNSBMNDAuNTAwLDE5LjUwMCBMNDAuNTAwLDE4LjUwMCBMMzkuODc1LDE3LjUwMCBMMzkuMTI1LDE3LjAwMCBMMzguNTAwLDE3LjAwMCBMMzguMzc1LDE2Ljg3NSBMMzcuNjI1LDE2Ljg3NSBMMzcuNTAwLDE3LjAwMCBMMjIuMzc1LDE3LjAwMCBMMjIuMjUwLDE2Ljg3NSBMMjEuNTAwLDE2Ljg3NSBMMjEuMzc1LDE3LjAwMCBMMjAuNzUwLDE3LjAwMCBMMjAuNTAwLDE3LjEyNSBMMTkuODc1LDE3Ljc1MCBaIE00NC44NzUsMTAuMjUwIEw0NC44NzUsMTAuODc1IEw0NS4yNTAsMTEuNzUwIEw0Ni41MDAsMTIuNjI1IEw0OS44NzUsMTIuNjI1IEw1MC41MDAsMTIuMzc1IEw1MS4zNzUsMTEuNTAwIEw1MS42MjUsMTEuMDAwIEw1MS42MjUsMTAuMTI1IEw1MS4yNTAsOS4zNzUgTDUwLjUwMCw4Ljc1MCBMNDkuODc1LDguNTAwIEw0Ni41MDAsOC41MDAgTDQ1LjYyNSw5LjAwMCBMNDUuMTI1LDkuNTAwIFogTTE5LjM3NSwxMC4yNTAgTDE5LjM3NSwxMC43NTAgTDE5Ljg3NSwxMS43NTAgTDIwLjM3NSwxMi4yNTAgTDIxLjI1MCwxMi42MjUgTDM4Ljc1MCwxMi42MjUgTDM5LjM3NSwxMi4zNzUgTDQwLjI1MCwxMS41MDAgTDQwLjUwMCwxMS4wMDAgTDQwLjUwMCwxMC4xMjUgTDQwLjEyNSw5LjM3NSBMMzkuNjI1LDguODc1IEwzOC4xMjUsOC4zNzUgTDM4LjAwMCw4LjUwMCBMMjIuMDAwLDguNTAwIEwyMS43NTAsOC4zNzUgTDIxLjYyNSw4LjUwMCBMMjAuNzUwLDguNjI1IEwyMC4xMjUsOS4wMDAgTDE5LjYyNSw5LjYyNSBaIE02Ljg3NSw0LjEyNSBMOC4yNTAsNC4xMjUgTDkuNjI1LDQuODc1IEwxMC4yNTAsNS41MDAgTDEwLjc1MCw2LjI1MCBMMTEuMDAwLDcuMDAwIEwxMS4wMDAsMjEuMzc1IEwxMC44NzUsMjEuNjI1IEwxMC4zNzUsMjIuMDAwIEw0Ljc1MCwyMi4wMDAgTDQuNTAwLDIxLjg3NSBMNC4wMDAsMjEuMjUwIEw0LjAwMCw3LjM3NSBMNC4xMjUsNy4yNTAgTDQuMTI1LDYuNjI1IEw0Ljc1MCw1LjYyNSBMNS42MjUsNC43NTAgWiBNMTUuMDAwLDQuMTI1IEwxNS4zNzUsNC4wMDAgTDE2LjAwMCw0LjAwMCBMMTYuMTI1LDQuMTI1IEw1My4yNTAsNC4xMjUgTDU0LjYyNSw0Ljg3NSBMNTUuNzUwLDYuMjUwIEw1Ni4wMDAsNy4wMDAgTDU2LjAwMCwyNC41MDAgTDU1LjYyNSwyNS4wMDAgTDU1LjM3NSwyNS4xMjUgTDUxLjUwMCwyNS4xMjUgTDUxLjM3NSwyNS4yNTAgTDUwLjYyNSwyNS4yNTAgTDUwLjEyNSwyNS41MDAgTDQ5LjYyNSwyNS41MDAgTDQ5LjI1MCwyNS43NTAgTDQ3Ljc1MCwyNi4wMDAgTDQ2LjM3NSwyNi42MjUgTDQ2LjEyNSwyNi44NzUgTDQ1LjUwMCwyNy4wMDAgTDQ0LjYyNSwyNy41MDAgTDQ0LjI1MCwyNy44NzUgTDQzLjc1MCwyOC4wMDAgTDQyLjI1MCwyOS4xMjUgTDQwLjUwMCwzMC43NTAgTDM5LjEyNSwzMi4zNzUgTDM4LjYyNSwzMy4yNTAgTDM3LjYyNSwzMy44NzUgTDIxLjg3NSwzMy44NzUgTDIxLjc1MCwzMy43NTAgTDIxLjYyNSwzMy44NzUgTDIwLjUwMCwzNC4wMDAgTDE5Ljc1MCwzNC43NTAgTDE5LjM3NSwzNS41MDAgTDE5LjUwMCwzNi41MDAgTDIwLjAwMCwzNy4yNTAgTDIwLjM3NSwzNy42MjUgTDIxLjAwMCwzNy44NzUgTDM1LjYyNSwzNy44NzUgTDM2LjEyNSwzOC4zNzUgTDM2LjEyNSwzOS4xMjUgTDM2LjAwMCwzOS4yNTAgTDM1Ljg3NSw0MC41MDAgTDM1Ljc1MCw0MC42MjUgTDM1Ljc1MCw0MS41MDAgTDM1LjEyNSw0Mi4xMjUgTDM0Ljc1MCw0Mi4xMjUgTDM0LjYyNSw0Mi4yNTAgTDMzLjM3NSw0Mi4yNTAgTDMzLjI1MCw0Mi4xMjUgTDMzLjAwMCw0Mi4yNTAgTDIyLjI1MCw0Mi4yNTAgTDIyLjEyNSw0Mi4xMjUgTDIxLjUwMCw0Mi4xMjUgTDIwLjYyNSw0Mi4zNzUgTDE5LjYyNSw0My4zNzUgTDE5LjM3NSw0NC4wMDAgTDE5LjM3NSw0NC41MDAgTDE5Ljc1MCw0NS4zNzUgTDIwLjM3NSw0Ni4wMDAgTDIxLjUwMCw0Ni4zNzUgTDMzLjc1MCw0Ni4zNzUgTDMzLjg3NSw0Ni4yNTAgTDM1LjAwMCw0Ni4yNTAgTDM1LjM3NSw0Ni4zNzUgTDM1Ljg3NSw0Ni44NzUgTDM2LjEyNSw0Ny4zNzUgTDM2LjI1MCw0OC4zNzUgTDM2Ljg3NSw0OS42MjUgTDM2Ljg3NSw1MC4yNTAgTDM2Ljc1MCw1MC41MDAgTDM2LjM3NSw1MC43NTAgTDIyLjAwMCw1MC43NTAgTDIxLjg3NSw1MC42MjUgTDIxLjAwMCw1MC43NTAgTDIwLjM3NSw1MS4wMDAgTDE5Ljc1MCw1MS42MjUgTDE5LjM3NSw1Mi41MDAgTDE5LjUwMCw1My4zNzUgTDIwLjI1MCw1NC4zNzUgTDIwLjg3NSw1NC43NTAgTDIxLjUwMCw1NC43NTAgTDIxLjYyNSw1NC44NzUgTDIyLjAwMCw1NC44NzUgTDIyLjEyNSw1NC43NTAgTDM5LjAwMCw1NC43NTAgTDM5LjEyNSw1NC42MjUgTDM5LjYyNSw1NC43NTAgTDQyLjc1MCw1Ny43NTAgTDQzLjEyNSw1Ny44NzUgTDQ0LjAwMCw1OC42MjUgTDQ1LjEyNSw1OS4xMjUgTDQ2LjAwMCw1OS43NTAgTDQ3LjM3NSw2MC4xMjUgTDQ3LjYyNSw2MC4zNzUgTDQ4LjI1MCw2MC41MDAgTDQ4LjYyNSw2MC43NTAgTDUwLjUwMCw2MS4wMDAgTDUwLjYyNSw2MS4xMjUgTDUyLjM3NSw2MS4yNTAgTDUyLjUwMCw2MS4zNzUgTDU0LjYyNSw2MS4zNzUgTDU0Ljc1MCw2MS4yNTAgTDU1LjM3NSw2MS4yNTAgTDU1Ljg3NSw2MS43NTAgTDU2LjAwMCw2Mi4xMjUgTDU2LjAwMCw2Ni4xMjUgTDU1LjYyNSw2Ni42MjUgTDU1LjI1MCw2Ni43NTAgTDU0LjM3NSw2Ni4yNTAgTDUzLjI1MCw2NS44NzUgTDUyLjEyNSw2NS43NTAgTDUyLjAwMCw2NS44NzUgTDUxLjUwMCw2NS44NzUgTDUxLjAwMCw2Ni4xMjUgTDUwLjYyNSw2Ni4xMjUgTDQ5LjI1MCw2Ni44NzUgTDQ4Ljg3NSw2Ni44NzUgTDQ3Ljc1MCw2Ny4yNTAgTDQ3LjEyNSw2Ny42MjUgTDQ2LjM3NSw2Ny42MjUgTDQ1LjUwMCw2Ny4xMjUgTDQzLjc1MCw2Ni42MjUgTDQzLjI1MCw2Ni4yNTAgTDQxLjUwMCw2NS43NTAgTDQwLjc1MCw2NS43NTAgTDQwLjYyNSw2NS44NzUgTDM5Ljc1MCw2Ni4wMDAgTDM4LjAwMCw2Ni44NzUgTDM3LjYyNSw2Ni44NzUgTDM2LjUwMCw2Ny4yNTAgTDM1Ljg3NSw2Ny42MjUgTDM1LjEyNSw2Ny42MjUgTDM0LjI1MCw2Ny4xMjUgTDMyLjc1MCw2Ni43NTAgTDMyLjI1MCw2Ni4zNzUgTDMxLjYyNSw2Ni4yNTAgTDMxLjI1MCw2Ni4wMDAgTDMwLjg3NSw2Ni4wMDAgTDMwLjI1MCw2NS43NTAgTDI5LjUwMCw2NS43NTAgTDI3Ljg3NSw2Ni4yNTAgTDI3LjAwMCw2Ni43NTAgTDI1Ljg3NSw2Ny4xMjUgTDI1LjUwMCw2Ny4xMjUgTDI0LjYyNSw2Ny42MjUgTDI0LjAwMCw2Ny42MjUgTDIzLjAwMCw2Ny4xMjUgTDIxLjUwMCw2Ni43NTAgTDIxLjI1MCw2Ni41MDAgTDIwLjM3NSw2Ni4xMjUgTDE5LjEyNSw2NS44NzUgTDE5LjAwMCw2NS43NTAgTDE3Ljc1MCw2NS44NzUgTDE2LjEyNSw2Ni42MjUgTDE1LjM3NSw2Ni42MjUgTDE1LjAwMCw2Ni4xMjUgTDE1LjAwMCw2LjM3NSBMMTQuNjI1LDUuMTI1IEwxNC42MjUsNC41MDAgWiBNMy41MDAsMS4xMjUgTDEuNzUwLDIuNzUwIEwxLjAwMCwzLjc1MCBMMS4wMDAsNC4wMDAgTDAuMzc1LDUuMDAwIEwwLjAwMCw1LjAwMCBMMC4wMDAsMjUuMjUwIEwwLjM3NSwyNS4yNTAgTDEuNTAwLDI2LjAwMCBMMTAuMjUwLDI2LjAwMCBMMTAuNTAwLDI2LjEyNSBMMTEuMDAwLDI2Ljc1MCBMMTEuMDAwLDcwLjM3NSBMMTEuNjI1LDcxLjI1MCBMMTEuNzUwLDcxLjg3NSBMMTQuNzUwLDcxLjg3NSBMMTQuNzUwLDcxLjYyNSBMMTUuNTAwLDcxLjAwMCBMMTcuMTI1LDcwLjYyNSBMMTguMjUwLDcwLjAwMCBMMTkuMDAwLDcwLjAwMCBMMjAuNTAwLDcwLjc1MCBMMjEuNzUwLDcxLjAwMCBMMjIuNTAwLDcxLjUwMCBMMjIuNTAwLDcxLjg3NSBMMjYuMTI1LDcxLjg3NSBMMjYuMTI1LDcxLjUwMCBMMjYuNTAwLDcxLjEyNSBMMjguMzc1LDcwLjYyNSBMMjguNjI1LDcwLjM3NSBMMjkuNTAwLDcwLjAwMCBMMzAuMjUwLDcwLjAwMCBMMzEuNzUwLDcwLjc1MCBMMzMuMDAwLDcxLjAwMCBMMzMuNzUwLDcxLjYyNSBMMzMuNzUwLDcxLjg3NSBMMzcuMjUwLDcxLjg3NSBMMzcuMzc1LDcxLjUwMCBMMzcuNzUwLDcxLjEyNSBMMzkuMjUwLDcwLjc1MCBMNDAuNzUwLDcwLjAwMCBMNDEuNTAwLDcwLjAwMCBMNDMuMDAwLDcwLjc1MCBMNDQuMjUwLDcxLjAwMCBMNDUuMDAwLDcxLjYyNSBMNDUuMDAwLDcxLjg3NSBMNDguNTAwLDcxLjg3NSBMNDguNTAwLDcxLjYyNSBMNDkuMDAwLDcxLjEyNSBMNDkuMjUwLDcxLjEyNSBMNDkuNjI1LDcwLjg3NSBMNTAuNTAwLDcwLjc1MCBMNTIuMDAwLDcwLjAwMCBMNTIuNzUwLDcwLjAwMCBMNTQuNjI1LDcwLjg3NSBMNTUuNTAwLDcxLjAwMCBMNTYuMjUwLDcxLjUwMCBMNTYuMjUwLDcxLjg3NSBMNTkuMjUwLDcxLjg3NSBMNTkuMjUwLDcxLjYyNSBMNjAuMDAwLDcwLjM3NSBMNjAuMDAwLDYwLjg3NSBMNjAuMTI1LDYwLjUwMCBMNjAuNjI1LDYwLjAwMCBMNjEuMTI1LDU5Ljg3NSBMNjIuMTI1LDU5LjM3NSBMNjIuNTAwLDU5LjAwMCBMNjMuMjUwLDU4Ljc1MCBMNjUuODc1LDU2Ljc1MCBMNjcuODc1LDU0LjYyNSBMNjguNzUwLDUzLjUwMCBMNjkuMjUwLDUyLjUwMCBMNjkuNjI1LDUyLjEyNSBMNzAuMTI1LDUwLjc1MCBMNzAuNjI1LDUwLjAwMCBMNzEuMTI1LDQ4LjAwMCBMNzEuNTAwLDQ3LjM3NSBMNzEuODc1LDQ3LjM3NSBMNzEuODc1LDM5LjEyNSBMNzEuNjI1LDM5LjEyNSBMNzEuMzc1LDM4Ljg3NSBMNzEuMDAwLDM4LjEyNSBMNzEuMDAwLDM3LjYyNSBMNzAuNzUwLDM3LjEyNSBMNzAuNzUwLDM2Ljc1MCBMNjkuODc1LDM1LjEyNSBMNjkuODc1LDM0Ljg3NSBMNjguNTAwLDMyLjYyNSBMNjcuODc1LDMyLjAwMCBMNjcuNzUwLDMxLjYyNSBMNjUuMjUwLDI5LjEyNSBMNjQuODc1LDI5LjAwMCBMNjQuMjUwLDI4LjM3NSBMNjIuODc1LDI3LjYyNSBMNjIuNTAwLDI3LjI1MCBMNjAuNzUwLDI2LjUwMCBMNjAuMDAwLDI1LjYyNSBMNjAuMDAwLDYuMzc1IEw1OS44NzUsNi4yNTAgTDU5Ljg3NSw1LjYyNSBMNTkuNjI1LDQuODc1IEw1OC42MjUsMy4xMjUgTDU4LjEyNSwyLjUwMCBMNTYuNTAwLDEuMTI1IEw1NS41MDAsMC43NTAgTDU1LjEyNSwwLjM3NSBMNTUuMTI1LDAuMDAwIEw1LjAwMCwwLjAwMCBMNS4wMDAsMC4yNTAgTDQuNTAwLDAuNzUwIFoiLz48L3N2Zz4=',
};
// The supplied About image has a solid raster backdrop baked into it.  This
// is the same information-mark silhouette extracted to transparent pixels,
// so it stays crisp at every size and cannot paint a square behind the icon.
var CLEAN_ACCOUNT_ABOUT_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEgAAABICAYAAABV7bNHAAAAIGNIUk0AAHomAACAhAAA+gAAAIDoAAB1MAAA6mAAADqYAAAXcJy6UTwAAAAGYktHRAD/AP8A/6C9p5MAAAAHdElNRQfqCRcONCbYbMQTAAAKp0lEQVR42u2ba6xcVRXHfzNzZ+beUlraFFG8NSUW8dUqwQfU0hZRjKaVEMH4qI9oRL9IQAOKRIqJiUZNfHwwQf1AKFSKJIo0QYohEiVYpCa1voVUobQgUloK7Z17Z2b5Ya2Vs2c7M+ecOefSa3JXsnPmnDl777X/e+219l5rnYqIME+DqXqiGZjrNA9QCs0DlELzAKXQPEApNNsAjQE1+70EWA4sBc4BBGjbdVjxd84BlgGnRvyPzeYAKrNk5utABZgGXgosAr4NvMcGPMqgugbIH4BLULD/CDwDNKyvOQ/QmJUpYCGwHrgIuAJoRcDUUMmopLTp73ScZ/tdB74H7ATutz4rwMxcBahmDLaBTwErgWvs3gfkS1rIP+MNa78bgFBDQf8q8GX7v2Z9zimAXMQ/AaxDl8Ai4LgNoG7vuT6p2PM8EuSg1KNnHWvrNmAP8C1gHJXYwoMrA6AxG/hlwFagSSLuzT5MVoCnDcSFqEQMoyrwPPBTVEF3I1ArBob39TngOwZk8eUmIkVK3a7vFqWWiEyJSFdEOlb8uYjIB0RkUkTOHKGvSRHZYO207er9dK2Prog8LSJPich7Ix5HKkXAGbPrBQEInWgAx+y6xd4dD+rXchZEpCIiy+z39db2tIjMBIC1g/sLgnovKkAOzroAEAdnxsoTIrItmsVKUPL2Gdbz9r4hIgdtIkKQOsEkrXuxJciZ22DMSHD1pXRfEaZylKpdt0X9dwOepo3n2ih9jMrQu0TkaATOlF1/ISILJFlGRQbftFIZ8o5L880RH85XW0Q22zuN2QTIwblYRA5JrxJ2pu4SkcUy+jIKl9NYcD+W8n7NpORHA0BqicgnR5m0PEy7gt0aifN0AM7JBmQ1DxN9BouIrBWRu0Vkh4i8KgBuGKB1EflBxF9HVD+1ROTyjIDnBsj1zsess7bNjivGX9o7Y3lnqM9AEZHXmJS6BOwTkaUZ6jqfN0WT52Bttf+bZQLkaF9sncxIYk5FRHYHIBaRHC+niVqljg3MB7k/Q/sVSfTMHQFI3aCdK6NJH1qyuDt8p7vCrm3bvfpu9rFgR5u2K85CdWACPUI0SI4pLyHdPSO2e24AlwIPWv0uyY7+FcG7qZQVoHXo9r2FnnPE6u5AjwxVync3hGB3sg6IxI8E6hrxcdbRI9BVwIfJ6HbJ6jDzwVdIDoovGDjxYIrSEXTmm8Ax9MBbA+4m+yl9xsb2GeBxEml35935Blh6exkVtFsG1z/+e6IEndNPSZ8qutl02p5HsUbluqAdP7OJZNxhZznNrwD2oWJeJVleV6OuhbKpikrkStQD2QVuB/5NIsF5qAYcRfVaqKPOBXalVc4C0MuB/SRuhq51utyezwZVrfgS8OUwim9mAniOxP/kE7wH2AAcTmMkjX7lYKLo11Alt590Z1dWqkTFnfVOMyOCA6rDLrTf7tfuAG9A/VFDKYvzfGUwCKd9wbMyXJL92qgDC2wwxyhmCB4d0FeqgOTZB+VqOActAc60chbwOtRzeCUq/keBtxbsN6wXTnQq6FkkqB9TZTjF3Y99BXADvW7TMIrxOOqihdGl9SiwF1hFr8t2HbAt7+AHUWXEeoPIAdgN/BA4aPczVlp2fy3wCImSzUtVVBI/bfftgP9bs1TOSm101u8C/mzPiugfB+ge4HLggN17KMc3dWGoqAg1gt/eVuruPw9APqDt6G531BmNKQYC+uuJohYzBMPbaqRVmgvJCw58qDBnUH10E8kyKC0YSDKxqROcB6CGDeYW4Gx61/Ko5LGr7wJrSHbrDtY/g76LUj8JTZXKvEraZ3u8BIZDBpfa1YHxZfecXctYyqGEentPlglQ2Wkgnv3RQDNA/Jm7IW5BM0IaFIuQOjCrgj782ZvLAKjV51kZIu+OsGuBd1g/ngAB5eqcSeBGkiSKzOPPAlDTruF6LcM55hIZ6wN/XmZiVNhWmDDRSauYBaAv2tVP8QDXo+ekIuejGBA/adeBJ1APJpQjSWEb4fkxfeuQwWk0aQ4mj2S4s36ygGPMIx9vE5Fnrb0wXPybPI71DE44d76FzvurynLa1wdhW4L0nAGcguqfkJdq9F4RqgFr+/D92yyVsyppd5pXgjp7SZbcqBSb3hp65FhDr8OsCJ0c9eOgZ1IPWQA6gDq5x+hVzotIfEV5yZWjh2BCSXGrKej+aPGIfbil3YMamq7xXwc+hLpbS4tq/Af4F8n5yxX2vfZ/M2M73qcA5wFfI9kLEbUlwE+Aj9p9Hqvme6zXk3gNw0nILPlZABoD/gFcZ+/PBJ0tQrNYW+TfG0n029v8pl1vA16NnvYhu8V0K/UWNFS0hCRw2AT+ikpVpjazAOTL4UHg1yTi2kXFfzuwEZ2xPDqpnwLuosG9H6MSth74O73nszTyY9Bn0Q3itNX3pbsd1Z+NTG1mNJUe795iJvJ4YPrbInJERDZFJnxQ8fj6eVFbYTLEoyJyxgim3vMINormKsbt7hKR5VEMrpTsDh/YhIjca515p56HeEMEZlaAwqwwsYGdHg04z97qQumfSPonETklDzhZ90Gh+LeAdwK/R3VTx0R6GtgCvC9YatUh7YDGzZuoq8OX3JtQy3iA/AnhvmRfRpKK7AYB1NAcJsktyER5/TluSTyjo2OMuV/nDmATGqzzZPFBfbxgYH7B6tdR//QRel0reclBdb1VQ48u6+33VJ7G8gLkCu8SNLPDIxNh5vzPbZBvDJhtMnhX7EHCdvRsVAoNRbwpzN3uKB5B72wTcKeB1KL3hFxFTeylqLltoRKSZ7/UjxpWmvyvxXS+/oYu0WbwbDFqFeMs/XQqeAgcF5HbTQk+L70Z8G6dHhKRq0VktSTpbw27ZknO9PcbQ/4bZG2nAp4eGMEqFva5TAMfR5fHB0m+0aiSKMpVqOfuIjQE/CXgkNX3pTmI3DBgbX7ffi9Bnfk7TJJq9J4T+7U5mg+rgASFJnu5me2dwRYgzFM+Hszk/aKZq7tE5JoBs+qStVlEHrb3d0Zm+xER+Zmoa8Q/T5hzEuRr+iAaIt4I/A5YTaKL/Kufjs3i+YH0nAV8hOQTJ4L/ZlBf9bLgv3ZwXQG80u4fQC3nQ6jeG+SiyU1lfS8Wfsg2DpyEnnkWkHgeu0Pqxd+N+X1crxYAD71REN8aHLH+w0+x/JuyG9G0vMyfcJYVOHRTXUH1zrNohsZaVLqeIgknuzegG/wOnw27DxMv2yT5Pv5/BXWR+ME5zDfCgMtFZUdWnRGf2b3A6einmbvRuL6n9/onltMkCQth8RluGCh+uLwTzQ3w52171wOZsZegUNrOrH5SbUzX0RSTW43ZrwOnodv+1cDbDbRwX+P3D6MehIV2/4yBfS7weTTyuhnVVe4J8HH52HLlA8U0W5+Fx+QZG/4xr4v9a9HtweEIoC7qa7oHVcChu8MVvi+/zWi+5Emozypcjn4M8rzEx4D3o95E12dzAqCQfGlhDA47kIbAOqh+3HFLNW3PJ1ALdgDNBbqMJF/a35tAk7W+QkZFPdtLrB+FTFWN0X6z5GHofpHdcAPpB+I2Gq4W4C/oN/WHgPvQJe1A5QoEnAiA4oEWjdKGA/bxPEmSkHU26jlYg54Pcy2ZE7HE/q9oLiRQzWmaByiF5gFKoXmAUmgeoBT6LwVwz+GRxxCLAAAAAElFTkSuQmCC';
// The supplied cart had a light raster background. This is the same cart
// silhouette thresholded and trimmed to transparent pixels, so it tints and
// scales exactly like the other bottom-navigation icons.
var CLEAN_NAV_CART_ICON = 'data:image/png;base64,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';
function suppliedMemberIcon(name){
  const src = name === 'navAssets' ? CLEAN_NAV_CART_ICON
    : name === 'accountAbout' ? CLEAN_ACCOUNT_ABOUT_ICON
    : SUPPLIED_MEMBER_ICON_ASSETS[name];
  return src ? `<span class="supplied-icon" style="--supplied-icon:url('${src}')"></span>` : '';
}

// Owner: "make when l can change figure/digit fonts in admin panel" -- the
// `.mono` class (every UGX figure/numeric stat) reads its font-family from
// the `--number-font` CSS custom property (see index.html), set from
// STATE.settings.numberFont by applyNumberFont() below. Keep this key set in
// sync with NUMBER_FONT_OPTIONS in server.js and the admin <select> options
// -- a value outside this map falls back to Bodoni Moda's stack rather than
// rendering with no font-family at all.
// Snow's beer-bottle illustration (ICONS.box) came across with the fork and
// was still the artwork on Choco's empty My Products screen -- a different
// company's product, in a different brand's style. Replaced with a neutral
// outline box in the app's own ink colour.
var EMPTY_ICON = '<svg viewBox="0 0 24 24" width="46" height="46" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8"/><path d="M2 8h20l-1.5-3.2A1.5 1.5 0 0 0 19.1 4H4.9a1.5 1.5 0 0 0-1.4.8Z"/><path d="M10 12h4"/></svg>';
var NUMBER_FONT_STACKS = {
  'Bodoni Moda': "'Bodoni Moda',Didot,'Playfair Display',Georgia,serif",
  'Playfair Display': "'Playfair Display',Didot,Georgia,serif",
  'DM Serif Display': "'DM Serif Display',Georgia,serif",
  'Georgia': "Georgia,'Times New Roman',serif",
  'Roboto Mono': "'Roboto Mono',ui-monospace,'SFMono-Regular',monospace",
  'JetBrains Mono': "'JetBrains Mono',ui-monospace,'SFMono-Regular',monospace",
  'Orbitron': "'Orbitron',ui-sans-serif,sans-serif",
  'System default': "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
};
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
// The name as plain text inside the round profile badge on Account. On
// `window` because two inline onerror="" attributes call it -- see
// renderAccount(). Font size divides by the name's length for the same reason
// chocoMarkHtml()'s does: the badge is a fixed 68px circle with overflow
// hidden, so a longer name at 19px would simply have its ends cut off.
// Uses brandName(), not brandNameKnown(): this is the fallback shown when the
// profile image itself failed to load, so an empty badge would be a hole in
// the card rather than a graceful blank.
// `box` is the diameter of the badge this is going into, and it defaults to
// 68 -- the Account profile card's circle, the only caller there used to be --
// so every existing call site is unchanged to the pixel. The team member
// avatars are 44px, and the sizing constants below were all tuned for 68:
// dropping the 19px wordmark into a 44px circle overflowed it.
window.brandTextMark = function(box){
  const name = brandName().toUpperCase();
  const k = (Number(box) || 68) / 68;
  const fs = Math.round(Math.min(19 * k, Math.max(9 * k, 95 * k / Math.max(1, name.length))));
  return `<span style="font-size:${Math.max(7, fs)}px;">${esc(name)}</span>`;
};
// The compact brand mark, used where a small logo is needed and no
// admin-uploaded image is set (the two manual-deposit screens, the Download
// screen). A skewed wordmark on the brand gradient.
//
// The font size divides by the NAME'S OWN length rather than the constant 3.4
// that suited five letters: at a fixed size a longer name simply ran out past
// the rounded square it sits in.
function chocoMarkHtml(size){
  const px = Number(size) || 44;
  const name = brandName().toUpperCase();
  const fs = Math.max(7, Math.round(px / (0.68 * Math.max(3, name.length))));
  return `<span style="display:inline-flex;align-items:center;justify-content:center;width:${px}px;height:${px}px;border-radius:${Math.round(px/4)}px;background:var(--choco-grad);color:#fff;font-weight:800;font-size:${fs}px;letter-spacing:.02em;">${esc(name)}</span>`;
}
// Owner: the box sits right after the "+251" chip, so the number is shown the way it is dialled from abroad,
// +251 986433477: NO leading 0 (a number typed or auto-filled as 0986433477, or as +251986433477 or
// 251986433477, is shown as 986433477). cleanPhone()/localDigits() still accept every form, so nothing that
// was saved with a 0 stops working.
function sanitizePhoneInput(el){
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
    btn.innerHTML = showing ? ICONS.eyeOff : ICONS.eye;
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
  unlockBodyScroll();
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
  const pf = regionPrefixes(), keepsZero = pf.length > 0 && pf.every(x => String(x).startsWith('0'));
  if (!keepsZero && s.startsWith('0') && s.length === len + 1) return s.slice(1);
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
  return loginAddressFor(phone, REGION.usesBareLocal !== false);
}
function loginAddressFor(phone, bare){
  const pf = regionPrefixes(), keepsZero = pf.length > 0 && pf.every(x => String(x).startsWith('0'));
  const local = localDigits(phone) || (keepsZero ? String(phone).replace(/\D/g,'') : String(phone).replace(/\D/g,'').replace(/^0+/, ''));
  return (bare ? local : dial() + local) + '@choco-platform.com';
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
// Owner: manual-pay's own network-selector screen deliberately assigns the
// OPPOSITE network's admin account to whichever tile the member taps (see
// manualPayConfirm()'s own comment), so "does this number match the network
// I picked" is no longer a meaningful check. This is a plain "is this a
// real Uganda mobile number at all" sanity check instead -- kept
// deliberately PERMISSIVE, not a strict MTN-vs-Airtel list, per the owner's
// own explicit "no need to put rules": Uganda's prefix assignments keep
// shifting (new blocks granted to operators, Mobile Number Portability
// approved 2025) and even the owner's own reference table needed a live
// correction mid-conversation (073, historically Africell's block --
// Africell exited Uganda in 2021 and where those numbers landed since is
// unconfirmed) -- so this only screens out something that clearly ISN'T a
// mobile number (a landline, a toll-free number, garbled digits), never a
// specific network match.
// Uganda's own two-digit mobile blocks, still used as the sanity check on
// the founding region. Other regions are screened on the prefix list the
// admin gave them (REGION.prefixes) instead -- there is no way to know
// another country's operator blocks from here, and a wrong hardcoded list
// would refuse real numbers.
var UGANDA_MOBILE_PREFIXES = ['70', '73', '74', '75', '76', '77', '78', '79'];
function isValidUgandaMobileNumber(raw){
  const d = localDigits(raw);
  if (!d) return false;
  if (REGION && REGION.isDefault !== false && dial() === '256')
    return d[0] === '7' && UGANDA_MOBILE_PREFIXES.indexOf(d.slice(0, 2)) !== -1;
  const pfx = regionPrefixes();
  return !pfx.length || pfx.some(p => d.startsWith(p));
}
function showAuthTab(tab){
  if (tab === 'forgot') { try { paintForgotSupport(); } catch (_) {} }
  $('loginPane').style.display = tab === 'login' ? '' : 'none';
  $('registerPane').style.display = tab === 'register' ? '' : 'none';
  $('forgotPane').style.display = tab === 'forgot' ? '' : 'none';
  // Clears any OTP already sent/verified for whichever pane is being
  // switched INTO -- a member who backs out of Sign Up partway through and
  // later taps it again should not have doRegister() silently reuse a
  // stale ticket from a previous attempt.
  if (tab === 'register') window._regOtp = { otpId: null, ticket: null, phone: '' };
  if (tab === 'forgot') window._forgotOtp = { otpId: null, ticket: null, phone: '' };
  stopSmsCodeListener();
}
// Owner: "there is a bug which shows 2 pages after registration, ie registration page combines with other
// pages". Once a member is inside the app, the sign-in screen must be put back to a clean Log In page:
// before this the Sign Up pane (with the phone, the password and the referral code still typed in) stayed
// the pane that was "on", so it was the page that came back, with those typed values, the next time the
// sign-in screen showed (after Log Out, an expired session, or a Back press).
function resetAuthScreen(){
  try {
    showAuthTab('login');
    for (const id of ['regPhone', 'regOtp', 'regPassword', 'regPassword2', 'regReferral',
                      'forgotPhone', 'forgotOtp', 'forgotPassword', 'forgotPassword2', 'loginPassword']) {
      const el = $(id); if (el) el.value = '';
    }
    window._regOtp = { otpId: null, ticket: null, phone: '' };
    window._forgotOtp = { otpId: null, ticket: null, phone: '' };
    setBtnLoading('regBtn', false, 'Register');
    setBtnLoading('loginBtn', false, 'Log In');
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
    $('loadingScreen').style.display = 'none';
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
// "<digits>@choco-platform.com" kept showing. The Firebase address is a
// pure function of the phone number, so nothing is lost by not storing it:
// tryAutoSignIn() rebuilds it with loginAddressCandidates().
async function storeCredentialIfPossible(email, pass, displayPhone){
  if (!credManSupported()) return;
  const local = displayPhone ? localDigits(displayPhone) : null;
  const id = local || email;
  try { await navigator.credentials.store(new PasswordCredential({ id, password: pass, name: id })); } catch (_) {}
}
// Returns true if a stored credential was found AND a sign-in attempt was
// kicked off (the resulting snow-auth event -- success or failure -- drives
// the UI from there); false means "nothing to do, show the normal auth
// screen". mediation:'silent' never shows any browser UI -- it resolves to
// null immediately if there's more than one saved credential or the user
// previously signed out (see doLogout's preventSilentAccess() below).
async function tryAutoSignIn(){
  if (!credManSupported()) return false;
  try {
    const cred = await navigator.credentials.get({ password: true, mediation: 'silent' });
    if (!cred || cred.type !== 'password' || !cred.password) return false;
    // A credential saved by this version has the phone number as its id;
    // one saved before that still holds the Firebase address (contains "@")
    // and is used as-is.
    const phone = String(cred.id).includes('@') ? null : cleanPhone(cred.id);
    const tries = String(cred.id).includes('@') ? [cred.id] : (phone ? loginAddressCandidates(phone) : []);
    let signedIn = false;
    for (const addr of tries) {
      try { await window.fbSignIn(addr, cred.password); signedIn = true; break; }
      catch (e) {
        const code = (e && e.code) || '';
        if (code !== 'auth/invalid-credential' && code !== 'auth/wrong-password' && code !== 'auth/user-not-found') return false;
      }
    }
    return signedIn;
  } catch (_) { return false; }
}
window.doLogin = async function(){
  if (window._loginInProgress) return;
  window._loginInProgress = true;
  try {
  if (window._logoutPromise) await window._logoutPromise;
  const phone = cleanPhone($('loginPhone').value);
  const pass = $('loginPassword').value;
  if (!phone) return notify('Enter a valid ' + regionName() + ' mobile number.');
  if (!pass) return notify('Enter your password.');
  setBtnLoading('loginBtn', true, 'Log In', 'Logging in…');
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
  }
  catch (e) {
    window._pendingLoginSuccess = false;
    notify(fbErrMsg(e));
    setBtnLoading('loginBtn', false, 'Log In');
  }
  } finally {
    window._loginInProgress = false;
    if (!window._suppressAutofillLogin) window._autofillLoginTried = false;
    setBtnLoading('loginBtn', false, 'Log In');
  }
};
// ── SIGN UP: phone -> OTP -> password -> confirm password ──
// Rebuilt to the owner's exact mockup: ONE screen -- phone, verification
// code (with an inline Send Code button), password, confirm password,
// invitation code -- not the earlier 3-step wizard. Send Code just fills
// otpId; the actual OTP verify happens inside doRegister() itself, right
// before Firebase account creation, so the whole flow is still exactly two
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
  // See firebaseReady(): without the sign-in service there is nothing to
  // create the account with, and the code below would only throw at the member.
  if (!(window.fbCreateUser && window.fbAuth)) {
    setBtnLoading('regBtn', true, 'Register', 'Connecting…');
    const ready = await firebaseReady(8000, 'fbCreateUser');
    setBtnLoading('regBtn', false, 'Register');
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
    if (!checked) setBtnLoading('regBtn', true, 'Register', 'Verifying code…');
    const r = await regVerifyOtp(code);
    if (!r.ok) {
      setBtnLoading('regBtn', false, 'Register');
      return regError(r.stale ? 'A new code was sent. Enter the latest code.' : (r.message || 'Incorrect verification code.'));
    }
  }
  setBtnLoading('regBtn', true, 'Register', 'Creating your account…');
  STATE.refCode = referral;
  window._pendingRegPin = '';
  window._pendingRegPhone = phone;
  window._pendingRegOtpTicket = window._regOtp.ticket;
  try {
    const email = phoneToEmail(phone);
    await window.fbCreateUser(email, pass);
    storeCredentialIfPossible(email, pass, phone);
  }
  catch (e) {
    // Owner-reported real bug: a Firebase Auth account can exist with no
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
    // No Firebase account came out of this attempt, so what was staged for
    // finishing it means nothing. Left set, the next thing to sign in on this
    // tab -- possibly a different member logging in -- would be treated by
    // bootFromNetwork() as a registration that just happened: a needless
    // /register call, and a "Registration successful" toast on a plain login.
    window._pendingRegPin = ''; window._pendingRegPhone = ''; window._pendingRegOtpTicket = '';
    regError(fbErrMsg(e));
    setBtnLoading('regBtn', false, 'Register');
  }
};
// ── FORGOT PASSWORD: phone -> OTP -> new password, one screen ──
// Reached from the Log In screen. No Firebase session exists yet (the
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
  const s = STATE.settings || {};
  const link = (href, label, extra) => `<a class="af-btn-v2" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;${extra || ''}" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  const out = [];
  if (s.supportTelegram) out.push(link(s.supportTelegram, 'Telegram Customer Service'));
  if (s.whatsappContact) out.push(link(s.whatsappContact, 'WhatsApp Support'));
  if (s.telegramGroup) out.push(link(s.telegramGroup, 'Telegram Group'));
  box.innerHTML = out.length ? out.join('') : '';
  applyLanguage();
}
window.doForgotSendOtp = async function(){
  const phone = cleanPhone($('forgotPhone').value);
  if (!phone) return forgotError('Enter a valid ' + regionName() + ' mobile number.');
  forgotError('');
  setBtnLoading('forgotSendOtpBtn', true, 'Send Code', 'Sending…');
  const d = await post('/auth/otp/send', { purpose: 'reset', phone });
  setBtnLoading('forgotSendOtpBtn', false, 'Send Code');
  if (d.status !== 'success') return forgotError(d.message || 'Could not send the code');
  window._forgotOtp = { otpId: d.otpId, ticket: null, phone };
  const otpInput = $('forgotOtp');
  if (otpInput) { otpInput.value = ''; try { otpInput.focus(); } catch (_) {} }
  notify('Verification code sent. It can take a moment to arrive.');
  startOtpResendCooldown('forgotSendOtpBtn', 30);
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
  setBtnLoading('forgotSubmitBtn', true, 'Reset Password', 'Verifying code…');
  const v = await post('/auth/otp/verify', { otpId: window._forgotOtp.otpId, code });
  if (v.status !== 'success') { setBtnLoading('forgotSubmitBtn', false, 'Reset Password'); return forgotError(v.message || 'Incorrect verification code.'); }
  window._forgotOtp.ticket = v.ticket;
  setBtnLoading('forgotSubmitBtn', true, 'Reset Password', 'Resetting password…');
  const d = await post('/auth/reset/confirm', { phone: window._forgotOtp.phone, ticket: window._forgotOtp.ticket, newPassword: pass });
  setBtnLoading('forgotSubmitBtn', false, 'Reset Password');
  if (d.status !== 'success') return forgotError(d.message || 'Could not reset your password');
  notify('Password reset. Please log in.');
  window._forgotOtp = { otpId: null, ticket: null, phone: '' };
  $('loginPhone').value = $('forgotPhone').value;
  $('loginPassword').value = '';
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
  if (!auto && phoneInput) phoneInput.value = '';
  if (passwordInput) passwordInput.value = '';
  // Revoke the captured session without delaying the UI sign-out. The normal
  // api() epoch guard would intentionally cancel this call during logout.
  const leavingUser = window.fbAuth && window.fbAuth.currentUser;
  if (leavingUser) leavingUser.getIdToken().then(token => fetch(API_BASE + '/auth/session/logout', {
    method:'POST', headers:{Authorization:'Bearer ' + token}, signal:AbortSignal.timeout(5000)
  })).catch(() => {});
  _memberSession.clear();
  window._triedAutoSignIn = true;
  if (!auto) { try { sessionStorage.setItem('choco_relogin_required', '1'); } catch (_) {} }
  stopLiveRefresh();
  // Defense in depth alongside the _openSheetTitle fix on the checkin
  // countdown's own tick: a sign-out that happens to land while Daily
  // Check-in is still open shouldn't leave this ticking into a signed-out
  // session either.
  if (_checkinCountdownTimer) { clearInterval(_checkinCountdownTimer); _checkinCountdownTimer = null; }
  STATE.authEpoch++;
  Object.assign(STATE, { account: null, investments: null, teamStats: null, teamMembers: {1:null,2:null,3:null}, bankAccounts: null, transactions: null });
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
  // Fired together so Home receives its first activity rows before it paints.
  // The server caches completed activity; this is deliberately not generated
  // client-side so the ticker never invents financial events.
  const pSettings = api('/public/settings'), pProducts = api('/public/products');
  const pBanner = api('/public/banner');
  _artPromise = Promise.all([ api('/public/announcement-image'), api('/public/choco-images') ])
    .then(([ai, ci]) => { applyBootArtwork(ai, ci); })
    .catch(() => {});
  const [s, p, b] = await Promise.all([ pSettings, pProducts, pBanner ]);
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
  if (s.status === 'success') { applyRegion((s.settings || {}).region); }
  // The name has just arrived; paint it into the static markup and the tab
  // title. Three call sites in all -- here, the auth-screen prefetch, and the
  // cached instant-boot path -- because each is a way STATE.settings gets
  // filled, and whichever one wins the race has to be the one that applies it.
  applyBrandName();
  applyInnerBackgroundSettings();
  STATE.products = p.status === 'success' ? p.products : [];
  STATE.homeBanner = (b.status === 'success' && b.image) ? b.image : null;
  applyNumberFont();
}
// Everything the first screen does not need. Called when the three heavy
// replies land -- which may be before or after the app becomes visible, so
// it repaints whatever is currently on screen rather than assuming.
function applyBootArtwork(ai, ci){
  // `ai` (the removed announcement dialog's own image) is no longer read
  // here -- kept as a parameter only because its caller's Promise.all still
  // fetches it; not worth touching that sequence just to drop one entry.
  // Same reasoning once more for the two Choco-only slots: the Referral
  // page banner and the brand logo on the Account profile card.
  STATE.brandLogo = (ci.status === 'success' && ci.logo) ? ci.logo : null;
  syncBrandLogoImages();
  // Home's banner carousel, slides 2 and 3 (slide 1 is STATE.homeBanner,
  // fetched separately above -- it predates the carousel). Filtered to
  // whichever are actually set, so 1 or 2 slides render fine too, not only 3.
  STATE.homeSlides2n3 = [
    (ci.status === 'success' && ci.banner2) ? ci.banner2 : null,
    (ci.status === 'success' && ci.banner3) ? ci.banner3 : null,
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
  try { if (STATE.page === 'home' && $('app') && $('app').style.display !== 'none') paintHome(); } catch (_) {}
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
function applyAuthBackgrounds(){
  const s = STATE.settings || {};
  const root = document.documentElement;
  function set(prefix, image, opacityPct, blurPx){
    // url() is built here, so an unset slot yields `none` and the section
    // falls back to the brand gradient (hero) or plain white (card).
    // The quotes matter: a data URL is fine unquoted, but a filename with a
    // bracket or a space would break the declaration silently.
    root.style.setProperty('--auth-' + prefix + '-img',
      image ? 'url("' + String(image).replace(/"/g, '\\"') + '")' : 'none');
    const op = Number(opacityPct);
    root.style.setProperty('--auth-' + prefix + '-op',
      String(Number.isFinite(op) ? Math.min(100, Math.max(0, op)) / 100 : 1));
    const bl = Number(blurPx);
    root.style.setProperty('--auth-' + prefix + '-blur',
      (Number.isFinite(bl) ? Math.min(40, Math.max(0, bl)) : 0) + 'px');
  }
  set('hero', STATE.authHeroImage, s.authHeroOpacity, s.authHeroBlur);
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
window.addEventListener('snow-auth', ev => {
  handleMemberAuth(ev.detail).catch(() => {
    notify('Could not open your account. Please try logging in again.');
    $('loadingScreen').style.display = 'none';
    $('authScreen').style.display = '';
    setBtnLoading('loginBtn', false, 'Log In');
  });
});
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
    setBtnLoading('loginBtn', false, 'Log In');
    setBtnLoading('regBtn', false, 'Sign Up');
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
  unlockBodyScroll();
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
  showPage(STATE.page || 'home');
  maybeAnnounceOnEntry();
  if (window._pendingLoginSuccess) { window._pendingLoginSuccess = false; notify(t('Login successful ✓')); }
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
async function registerCurrentUser(pin, phone, otpTicket){
  let reg = await post('/register', { referralCode: STATE.refCode || '', pin: pin || '', phone: phone || '', otpTicket: otpTicket || '' });
  // Dropping the code and carrying on is only valid while a code is
  // OPTIONAL. Once it is required (the normal state, as soon as the platform
  // has members) retrying with an empty code just earns a REFERRAL_REQUIRED
  // rejection, so the member is told to correct the code instead. That is
  // recoverable rather than a dead end: their Firebase account now exists,
  // and tapping Sign Up again with the same number and password takes
  // doRegister()'s email-already-in-use branch, which signs them in and
  // finishes this same registration with the corrected code.
  if (reg.status === 'error' && reg.code === 'BAD_REFERRAL' && STATE.refCode && !referralIsRequired()) {
    notify(reg.message || t('That referral code is invalid. Continuing without it.'));
    STATE.refCode = '';
    reg = await post('/register', { referralCode: '', pin: pin || '', phone: phone || '', otpTicket: otpTicket || '' });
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
var SIGNUP_UNFINISHED_CODES = ['OTP_REQUIRED', 'REFERRAL_REQUIRED', 'BAD_REFERRAL', 'BAD_REFERRAL_REGION'];
async function abandonUnfinishedSignup(reg){
  $('loadingScreen').style.display = 'none';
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
  if (local && $('regPhone')) $('regPhone').value = (keepsLeadZero() ? '' : '0') + local;
  if ($('regReferral') && STATE.refCode) $('regReferral').value = STATE.refCode;
  setBtnLoading('regBtn', false, 'Register');
  notify(reg.code === 'OTP_REQUIRED'
    ? 'Your sign-up was not finished. Verify your number below to finish creating your account.'
    : (reg.message || 'Your sign-up was not finished.') + ' Complete your sign-up below.');
}
async function bootFromNetwork(uid){
  // Was `!!window._pendingRegOtpTicket` -- broke the moment OTP verification
  // could be off (that ticket is always null then, since no /auth/otp/verify
  // call ever happens). _pendingRegPhone is set unconditionally by
  // doRegister() right before Firebase account creation, regardless of the
  // OTP toggle, so it's the correct "did I just register in this tab"
  // signal for both the fast-path skip below and the signupFlow toast.
  const signupFlow = !!window._pendingRegPhone;
  let r;
  // subagent-audit-caught: a brand-new registration always paid for a
  // GUARANTEED-to-fail /account call first (the profile doc genuinely
  // doesn't exist yet the instant after Firebase account creation), THEN
  // /register, THEN a second /account -- three sequential network round
  // trips before the real prefetch even started, on every single signup --
  // owner: "the startup loader should load all data, and should be fast...
  // no taking long." doRegister() sets _pendingRegPin/_pendingRegPhone
  // right before creating the Firebase account, so their presence here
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
      setBtnLoading('regBtn', false, 'Register');
      return;
    }
    window._pendingRegPin = ''; window._pendingRegPhone = ''; window._pendingRegOtpTicket = '';
    r = await api('/account');
  } else {
    r = await api('/account');
    if (r.stale || !STATE.user || STATE.user.uid !== uid) return;
    if (r.status === 'error' && (r.code === 'NOT_FOUND' || r.code === 'REGISTRATION_REQUIRED' || r.message === 'User not found')) {
      // Ghost account (Firebase user exists, our profile never finished in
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
  showPage(STATE.page || 'home');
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
  home: suppliedMemberIcon('navHome'),
  assets: suppliedMemberIcon('navAssets'),
  network: suppliedMemberIcon('navNetwork'),
  account: suppliedMemberIcon('navAccount'),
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
    if (e.animationName === 'navTapSignal') {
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
    if (slot && slot.dataset.chocoNavIcon !== key) {
      slot.innerHTML = NAV_ICON_SVG[key] || '';
      slot.dataset.chocoNavIcon = key;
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
// in MongoDB behind choco-server, so there is no Firestore document to attach onSnapshot
// to. The equivalent behaviour without rebuilding the backend is this: a short
// poll that repaints IN PLACE. Nothing reloads, nothing navigates, and the
// member cannot tell the difference. (A genuine server push would be SSE from
// choco-server off a Mongo change stream -- a real option, and a much bigger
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
  _liveDelay = 0; _liveSigs = {}; _liveTeamAt = 0; _liveSettingsAt = 0;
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
    if (liveChanged('account', acc.account)) {
      // patchHomeBalances() writes only the specific figures and no-ops on a
      // page that has none, so it is safe on every screen -- and unlike
      // renderAccount() it cannot reset the member's scroll position, which
      // would read as the reload he does not want.
      patchHomeBalances();
    }
  } else ok = false;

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
  if (sheet === 'Transaction Statement') {
    const r = await api('/transactions');
    if (r.status === 'success' && _openSheetTitle === 'Transaction Statement') {
      STATE.transactions = r.transactions;
      STATE.transactionsTruncated = !!r.truncated;
      if (liveChanged('tx', r.transactions)) renderStatement();
    } else if (r.status !== 'success') ok = false;
    return ok;
  }
  if (sheet === 'Messages') {
    const r = await api('/messages');
    if (r.status === 'success' && _openSheetTitle === 'Messages') {
      STATE.messages = r.messages;
      if (liveChanged('messages', r.messages)) { renderMessagesList(); updateMessageBadge(); }
    } else if (r.status !== 'success') ok = false;
    return ok;
  }

  if (STATE.page === 'home' && !sheet) {
    const r = await api('/investments');
    if (r.status === 'success' && Array.isArray(r.investments)) {
      STATE.investments = r.investments;
      _investmentsLoadFailed = false;
      if (!_openSheetTitle && STATE.page === 'home' && liveChanged('investments', r.investments)) paintMyAssetsInner();
    } else ok = false;
  } else if (STATE.page === 'assets') {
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
        if (liveChanged('team', r)) paintNetwork();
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
  STATE.page = name;
  updateNavIcons();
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
  else if (name === 'account') await renderAccount();
  startLiveRefresh();
};
// Announcement dialog, reintroduced (owner: "we are going to introduce
// announcement dialog, so it will have channel and email buttons shaking
// and glowing, the cancel X sign will be top right... it opens from middle
// as usual and also just like mechanism of previous chipz clicking back to
// home stimulates it"). Was removed entirely in an earlier round (see
// choco/CLAUDE.md's "Design system" section) -- maybeShowAnnouncement() was
// deliberately kept as a no-op rather than deleted specifically so
// maybeAnnounceAfterSheet()'s five call sites never needed touching either
// time; this round just gives it a real body again. Content (annTitle/
// annBody) and the WhatsApp/email CTAs (whatsappGroup/telegramGroup) reuse
// the exact same admin settings and rendering pattern openSupportSheet()
// already established -- one set of contact fields, two places they show.
window.closeAnnouncement = function(){
  const bg = $('annBg');
  if (bg) bg.classList.remove('show');
  if (!isScrollLockOverlayOpen()) unlockBodyScroll();
};
function maybeShowAnnouncement(){
  const s = STATE.settings || {};
  if (!s.annEnabled || !(s.annTitle || s.annBody)) return;
  const bg = $('annBg'), sheet = $('annSheet');
  if (!bg || !sheet) return;
  const ctas = [];
  if (s.whatsappGroup) ctas.push(`<a class="whatsapp" href="${esc(s.whatsappGroup)}" target="_blank" rel="noopener">${ICONS.whatsapp}<span>WhatsApp Channel</span></a>`);
  if (s.telegramGroup) ctas.push(`<a class="telegram" href="${esc(s.telegramGroup)}" target="_blank" rel="noopener">${ICONS.telegram}<span>Telegram Group</span></a>`);
  sheet.innerHTML = `
    <button class="ann-close" onclick="closeAnnouncement()" aria-label="Close">${ICONS.x}</button>
    <div class="ann-mark">${ICONS.megaphone}</div>
    ${s.annTitle ? `<h3 class="ann-title">${esc(s.annTitle)}</h3>` : ''}
    ${s.annBody ? `<p class="ann-body">${esc(s.annBody)}</p>` : ''}
    ${ctas.length ? `<div class="ann-cta">${ctas.join('')}</div>` : ''}
  `;
  bg.classList.add('show');
  lockBodyScroll();
}

// ── HOME ──
// Cache-first: a page revisit paints instantly from whatever STATE already
// holds (no network wait, no loading affordance needed), then a background
// fetch quietly brings it up to date. `patchHomeBalances()` updates just the
// 3 money figures in place afterward (and on a standing timer via
// startLiveRefresh()) without rebuilding the page -- rebuilding would tear
// down and restart the ticker/chest-swing animations every few seconds.
async function renderHome(){
  const hadCache = !!STATE.account;
  const hadInvestments = Array.isArray(STATE.investments);
  if (hadCache) paintHome();
  const [accR, invR] = await Promise.all([ api('/account'), api('/investments') ]);
  if (accR.status === 'success') STATE.account = accR.account;
  if (invR.status === 'success' && Array.isArray(invR.investments)) {
    STATE.investments = invR.investments;
    _investmentsLoadFailed = false;
  } else if (!hadInvestments) {
    _investmentsLoadFailed = true;
  }
  if (STATE.page !== 'home') return; // navigated away while awaiting
  if (hadCache) patchHomeBalances(); else paintHome();
  paintMyAssetsInner();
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
  </div></div>`;
}
var _homeCarouselTimer = null;
var _homeCarouselIdx = 0;
// Self-terminating on the next tick once Home's own DOM nodes are gone --
// same idiom this file already uses for the check-in countdown and the
// turntable spin timer, so navigating away never leaves this ticking
// against a detached node.
function startHomeCarousel(){
  if (_homeCarouselTimer) { clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; }
  const slides = homeCarouselSlides();
  if (!slides) return;
  _homeCarouselIdx = 0;
  _homeCarouselTimer = setInterval(() => {
    const wrap = document.getElementById('homeCarouselTrack');
    const stack = wrap && wrap.querySelector('.hb-fade-stack');
    const current = stack && stack.querySelector('.hb-fade-current');
    const next = stack && stack.querySelector('.hb-fade-next');
    if (!stack || !current || !next) {
      clearInterval(_homeCarouselTimer); _homeCarouselTimer = null; return;
    }
    if (stack.classList.contains('hb-crossfading')) return;
    const nextIdx = (_homeCarouselIdx + 1) % slides.length;
    const afterIdx = (nextIdx + 1) % slides.length;
    const preload = new Image();
    preload.onload = () => {
      next.src = slides[nextIdx];
      requestAnimationFrame(() => stack.classList.add('hb-crossfading'));
      setTimeout(() => {
        current.src = slides[nextIdx];
        next.src = slides[afterIdx];
        _homeCarouselIdx = nextIdx;
        stack.classList.add('hb-fade-reset');
        stack.classList.remove('hb-crossfading');
        void stack.offsetWidth;
        stack.classList.remove('hb-fade-reset');
      }, 760);
    };
    preload.onerror = () => { _homeCarouselIdx = nextIdx; };
    preload.src = slides[nextIdx];
  }, 4500);
}
function paintHome(){
  const a = STATE.account || {};
  const st = STATE.settings || {};
  const unread = (STATE.messages || []).filter(m => !m.read).length;
  const bal = Number(a.walletBalance) || 0;
  const balText = fmtUGX(bal);
  // Owner's mockup: logo + tagline header, a 3-stat/wallet block and an
  // inline Daily Check-in card all live on Home now (previously the balance
  // lived on Account only, and Daily Check-in was sheet-only). The
  // Home now renders only the surfaces that belong to Choco's current design.
  let html = `
<div class="home-brand-title"><img id="homeBrandLogo" class="home-brand-logo" alt=""${STATE.brandLogo ? ` src="${esc(STATE.brandLogo)}"` : ''} style="display:${STATE.brandLogo ? 'block' : 'none'}" onerror="this.style.display='none'"><span>${esc(brandName())}</span></div>
${homeBannerBlockHtml(st)}
<div class="home-actions">
  <button class="home-action" onclick="openDepositSheet()">
    <span class="badge">${suppliedMemberIcon('deposit')}</span><span class="lbl">Recharge</span>
  </button>
  <button class="home-action" onclick="openWithdrawSheet()">
    <span class="badge">${suppliedMemberIcon('withdraw')}</span><span class="lbl">Withdraw</span>
  </button>
  <button class="home-action" onclick="navigatePage('network')">
    <span class="badge">${suppliedMemberIcon('invite')}</span><span class="lbl">Invite</span>
  </button>
  <button class="home-action" onclick="openSupportGroup()">
    <span class="badge">${suppliedMemberIcon('support')}</span><span class="lbl">Support</span>
  </button>
</div>
<div class="wallet-bal-card">
  <div class="wbc-row1">
    <span class="wbc-lbl">Total Wallet Balance</span>
  </div>
  <div class="wbc-row2">
    <span class="mono wbc-amt" id="homeWalletBalance">${esc(balText)}</span>
  </div>
</div>
<div class="home-stat-row">
  <div class="home-stat"><span class="hs-ic hs-gold">${ICONS.coinsStack}</span><div class="hs-lbl">Cumulative Earnings</div><div class="mono hs-val hs-gold-txt" id="homeTotalEarned">${esc(fmtUGX(Number(a.totalEarned) || 0))}</div></div>
  <div class="home-stat"><span class="hs-ic hs-red">${ICONS.arrowDownCircle}</span><div class="hs-lbl">Total Recharges</div><div class="mono hs-val hs-red-txt" id="homeTotalDeposited">${esc(fmtUGX(Number(a.totalDeposited) || 0))}</div></div>
  <div class="home-stat"><span class="hs-ic hs-dark">${ICONS.arrowUpCircle}</span><div class="hs-lbl">Total Withdrawals</div><div class="mono hs-val" id="homeTotalWithdrawn">${esc(fmtUGX(Number(a.totalWithdrawn) || 0))}</div></div>
</div>
<div class="checkin-card">
  <span class="cic-gift">${ICONS.checkinCalendar}</span>
  <div class="cic-text">
    <div class="cic-title">Daily Check-in</div>
    <div class="cic-sub">Check in daily to receive rewards and grow your earnings!</div>
  </div>
  <button class="cic-btn" onclick="openCheckinSheet()">Check In</button>
</div>
${ttEnabled() ? ttHomeCardHtml() : ''}
<section class="home-my-assets" aria-label="My Assets">
  <h2>My Assets</h2>
  <div id="myAssetsInner">${myAssetsInnerHtml()}</div>
</section>
<div style="height:8px;"></div>`;
  $('pageHost').innerHTML = '<div class="reveal-in">' + html + '</div>';
  startHomeCarousel();
}
function patchHomeBalances(){
  const account = STATE.account || {};
  for (const [id, key] of [['homeWalletBalance','walletBalance'], ['homeTotalEarned','totalEarned'], ['homeTotalDeposited','totalDeposited'], ['homeTotalWithdrawn','totalWithdrawn']]) {
    const el = $(id);
    if (el) el.textContent = fmtUGX(account[key]);
  }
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
  return { price, cycle, expected, daily: Math.round(expected / cycle) };
}
// One shared product-card renderer for Home's strip and the Products tab,
// so the two can never drift apart visually.
function productCardHtml(p){
  const { expected, cycle, daily: dailyPayout } = planFigures(p);
  const initial = esc(String(p.name || '').replace(/[^0-9]/g, '') || String(p.name || '?').trim()[0] || '?');
  const img = p.image
    // outerHTML, NOT parentNode.innerHTML: the product name now lives inside
    // .p-img alongside this image, so replacing the parent's contents would
    // take the name down with the broken image. This swaps out the <img>
    // alone.
    // The inner quotes must be HTML entities: the browser decodes them before the
    // handler is compiled, so the fallback markup is valid JS. Bare quotes here
    // would make the whole onerror a syntax error and no glyph would ever show.
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" onerror="this.outerHTML='&lt;div class=&quot;glyph&quot;&gt;${initial}&lt;/div&gt;'">`
    : `<div class="glyph">${initial}</div>`;
  return `
  <div class="p-card">
    <div class="p-img">${img}<div class="p-name">${esc(p.name)}</div></div>
    <div class="p-body">
      <div class="p-stats">
        <div class="p-stat"><div class="k">Price</div><div class="v">${fmtUGXCents(p.price)}</div></div>
        <div class="p-stat"><div class="k">Days</div><div class="v">${cycle}</div></div>
        <div class="p-stat"><div class="k">Daily</div><div class="v">${fmtUGXCents(dailyPayout)}</div></div>
        <div class="p-stat warm"><div class="k">Total</div><div class="v">${fmtUGXCents(expected)}</div></div>
      </div>
      ${productCtaHtml(p)}
    </div>
  </div>`;
}
// ── A PRODUCT'S BUY BUTTON, INCLUDING ITS SCHEDULE ──
//
// Owner: "make when l can time any product on its opening duration ie it can
// say coming soon in hh:mm:ss ... or even just putting as it is that coming
// soon." Three states, decided by the SERVER (publicProductView sends isOpen /
// openMode / opensAt):
//   open           -> Buy Now
//   'soon'         -> "Coming Soon", no clock. The plain checkbox.
//   'until'/'window' -> "Coming soon in HH:MM:SS", ticking down to opensAt.
//
// opensAt is an absolute epoch millisecond from the server, never a duration.
// A window like "opens 14:00" means 14:00 in EAT; computing that on the phone
// would be wrong by hours for anyone whose clock is set to another zone, and
// wrong by however far their clock has drifted.
//
// The button stays disabled either way; the countdown is a courtesy. The server
// re-checks the schedule inside /invest/create, so a card left open on screen
// as a window closes cannot be used to slip a purchase through.
function productCtaHtml(p){
  const open = p.isOpen !== false && !p.comingSoon;
  if (open) {
    return `<button class="primary-button p-cta" onclick="openInvestConfirm('${esc(p.key)}',this)">Buy Asset</button>`;
  }
  const at = Number(p.opensAt) || 0;
  if (!at || p.openMode === 'soon' || p.comingSoon) {
    return '<button class="primary-button p-cta" disabled>Coming Soon</button>';
  }
  return `<button class="primary-button p-cta" disabled data-opens-at="${at}">`
    + `Coming soon in ${fmtCountdown(at - Date.now())}</button>`;
}
// HH:MM:SS, and days folded into the hours rather than shown separately -- a
// product opening in two days reads "48:00:00", which is still a countdown. A
// finished one reads 00:00:00 rather than going negative.
function fmtCountdown(ms){
  let s = Math.max(0, Math.floor(Number(ms) / 1000));
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = n => String(n).padStart(2, '0');
  return pad(h) + ':' + pad(m) + ':' + pad(s);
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
      const left = Number(el.getAttribute('data-opens-at')) - Date.now();
      if (left <= 0) { due = true; el.textContent = 'Opening…'; return; }
      el.textContent = 'Coming soon in ' + fmtCountdown(left);
    });
    if (due) {
      clearInterval(_openCountdownTimer); _openCountdownTimer = null;
      refreshCatalogNow();
    }
  };
  tick();
  _openCountdownTimer = setInterval(tick, 1000);
}
async function refreshCatalogNow(){
  const r = await api('/public/products');
  if (r.status === 'success') {
    STATE.products = r.products;
    if (STATE.page === 'assets') paintAssets();
  }
}
// Opens whichever community channel the admin configured. Kept separate
// from Help Centre (the Service button) so the two tiles do different things.
window.openChannelLink = function(){
  const st = STATE.settings || {};
  const url = st.telegramGroup || st.telegramChannel || '';
  if (!url) { notify('No channel link is set yet.'); return; }
  window.open(url, '_blank', 'noopener');
};

// ── ASSETS (owner's 4th mockup round) ──
// "All Assets" is the mockup's own compact row layout -- a small thumbnail,
// name, an inline Price/Duration/Daily Cashback/Total Return strip, and a
// pill Purchase button -- built fresh rather than reusing productCardHtml()'s
// larger vertical card (explicitly what the owner asked NOT to reuse). It
// still shares the underlying data/logic that card uses: planFigures() for
// the figures and productCtaHtml()/openInvestConfirm() for the buy button
// and its open/soon/countdown states, so nothing about how a purchase
// actually works changed, only how the row looks.
//
window.switchAssetsTab = function(tab){
  showPage(tab === 'mine' ? 'home' : 'assets');
};
async function renderAssets(){
  const previousProducts = JSON.stringify(STATE.products);
  const hadProducts = (STATE.products || []).length > 0;
  if (hadProducts) paintAssets();
  else $('pageHost').innerHTML = '<div style="min-height:55vh;display:flex;align-items:center;justify-content:center;">' + MINI_RING_LOADER + '</div>';
  const pr = await api('/public/products');
  if (pr.status === 'success' && Array.isArray(pr.products)) STATE.products = pr.products;
  if (STATE.page !== 'assets') return; // navigated away while awaiting
  if (!hadProducts || previousProducts !== JSON.stringify(STATE.products)) paintAssets();
}
function assetRowHtml(p){
  const { expected, cycle, daily } = planFigures(p);
  const initial = esc(String(p.name || '?').trim()[0] || '?');
  const img = p.image
    ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" onerror="this.outerHTML='&lt;div class=&quot;ar-glyph&quot;&gt;${initial}&lt;/div&gt;'">`
    : `<div class="ar-glyph">${initial}</div>`;
  return `
  <div class="asset-row">
    <div class="asset-thumb">${img}</div>
    <div class="asset-body">
      <div class="asset-name">${esc(p.name)}</div>
      <div class="asset-stats">
        <span>Cost <b class="mono">${fmtUGX(Number(p.price) || 0)}</b></span>
        <span>Term <b>${cycle} Days</b></span>
        <span>Daily Yield <b class="mono">${fmtUGX(daily)}</b></span>
        <span>Expected Return <b class="mono">${fmtUGX(expected)}</b></span>
      </div>
      ${productCtaHtml(p)}
    </div>
  </div>`;
}
function paintAssets(){
  const products = STATE.products || [];
  const html = `
<div class="member-page-title">Assets</div>
<div id="assetsBody" style="padding:0 10px;">
  ${products.length ? products.map(assetRowHtml).join('') : '<div class="list-empty">No assets yet.</div>'}
</div>
<div style="height:20px;"></div>`;
  $('pageHost').innerHTML = '<div class="reveal-in">' + html + '</div>';
  startProductCountdowns();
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
// Random 4-character addresses (h6re.<domain>, suag.<domain>, 7wht.<domain>): a fresh one on every Share open and every Copy. The server names the
// domain (settings.shareDomain, set by deploy/set-wildcard.sh); with none set, or when the app is open somewhere else, the link keeps this origin.
var SHARE_LABEL_RESERVED = ['cay43cfo'];                    // the admin panel's own address
function shareRand(n){
  try { const a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] % n; } catch (_) { return Math.floor(Math.random() * n); }
}
function shareLabel(){
  const all = 'abcdefghijklmnopqrstuvwxyz0123456789', letters = 'abcdefghijklmnopqrstuvwxyz';
  let out = '';
  for (let i = 0; i < 4; i++) out += all[shareRand(all.length)];
  if (/^\d+$/.test(out)) out = letters[shareRand(letters.length)] + out.slice(1);   // never all digits
  return SHARE_LABEL_RESERVED.indexOf(out) >= 0 ? shareLabel() : out;
}
// Invite links use ONE fixed address, the app's own (https://app.<domain>), and the short form <origin>/code=<code> (owner: "let it just have
// https://app.choco.example.com/code=qbnt7kcf, so the path will be shortened"). The random 4-letter addresses are no longer handed out.
function shareOrigin(){
  const d = String((STATE.settings || {}).shareDomain || '').toLowerCase();
  const h = location.hostname.toLowerCase();
  if (!d || location.protocol !== 'https:' || !(h === d || h.endsWith('.' + d))) return location.origin;
  return 'https://app.' + d;
}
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
// Choco's compact triangle activity mark. It remains because the live payment
// polling screen still uses it as its processing indicator.
var PLAN_SPIN = '<span class="pspin" aria-hidden="true">'
  + '<span class="pspin-orbit"><i class="pspin-chip"></i><i class="pspin-chip"></i><i class="pspin-chip"></i></span>'
  + '<span class="pspin-glow"></span><span class="pspin-core"></span></span>';
// Payment polling has its own branded mark so the provider's legacy artwork
// can never leak onto this page. Keep the motion self-contained in CSS and
// leave the product-row PLAN_SPIN unchanged.
var DEPOSIT_POLL_SPIN = '<svg class="dep-poll-loader" viewBox="0 0 120 120" role="img" aria-label="Processing payment">'
  + '<circle class="dep-poll-track" cx="60" cy="60" r="50"/>'
  + '<circle class="dep-poll-arc dep-poll-arc-one" cx="60" cy="60" r="50"/>'
  + '<circle class="dep-poll-track" cx="60" cy="60" r="40"/>'
  + '<circle class="dep-poll-arc dep-poll-arc-two" cx="60" cy="60" r="40"/>'
  + '<circle class="dep-poll-track" cx="60" cy="60" r="30"/>'
  + '<circle class="dep-poll-arc dep-poll-arc-three" cx="60" cy="60" r="30"/>'
  + '<path class="dep-poll-drop" d="M60 41c-6.1 9-14 17.2-14 25.8a14 14 0 0 0 28 0C74 58.2 66.1 50 60 41Z"/>'
  + '<path class="dep-poll-highlight" d="M54.5 66.2c.5 3.7 2.7 5.8 6.4 6.2-1.3 1.7-3.2 2.6-5.2 2.3-3.4-.6-5.5-3.6-5.1-7 .2-1.6 1.2-3.2 2.8-4.7.2 1.1.6 2.2 1.1 3.2Z"/>'
  + '</svg>';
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
  const total = Number(inv.payoutsTotal)
    || (prod && Number(prod.cycle))
    || Number((STATE.settings || {}).cycleDays)
    || 150;
  const made = Math.min(Number(inv.payoutsMade) || 0, total);
  const expected = Number(inv.expectedReturn) || 0;
  const earned = Number(inv.paidOut) || 0;
  const matured = inv.status === 'matured' || made >= total;
  return {
    total, made, expected, earned, matured,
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
  const name = inv.tierLabel || p.name || 'Asset';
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
      <div><span>Earned</span><b class="mono">${fmtUGXCents(st.earned)}</b></div>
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
    return '<div class="my-assets-empty">Could not load your assets.</div>';
  }
  if (!investments.length) return '<div class="my-assets-empty">No investments yet. Browse Assets to get started.</div>';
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
window.switchTeamLevel = async function(level){
  _activeTeamLevel = level;
  document.querySelectorAll('.lv-switcher .lv').forEach(s => s.classList.toggle('on', Number(s.dataset.level)===level));
  // Keep the Commission Rate card in step with the selected level -- it
  // shows that level's own rate and member count in the mockup, not L1's.
  const t = STATE.teamStats || {}, rates = t.commRates || {}, team = t.team || {};
  const setTxt = (id, v) => { const el = $(id); if (el) el.textContent = v; };
  setTxt('teamCommLevelLabel', 'Level ' + level);
  setTxt('teamCommPct', (rates['l' + level] != null ? rates['l' + level] : 0) + '%');
  setTxt('teamCommMembers', ((team['l' + level]) || 0) + ' Members');
  if (!STATE.teamMembers[level]) {
    // The downline for a level that has not been fetched yet takes a real
    // round trip, and until this the box simply stayed as whatever the
    // PREVIOUS level had rendered -- so tapping Level 2 looked like Level 1's
    // members had been re-listed under a different heading, which is worse
    // than looking slow. Owner: "add the other loader ... while Loading users
    // on team of specific level ... it will be 4 triangles not Loading...".
    //
    // Painted BEFORE the await, and only for a level with nothing cached: a
    // level already in STATE.teamMembers renders instantly and a spinner that
    // flashes for one frame reads as a glitch.
    const box = $('teamMembersBox');
    if (box) box.innerHTML = teamLoadingHtml();
    const r = await api('/team/members?level=' + level);
    STATE.teamMembers[level] = r.status === 'success' ? r.members : [];
  }
  if (_activeTeamLevel === level) renderTeamMembers(level);
};
// The orbiting-chips mark, centred, while a list is in flight. PLAN_SPIN is
// the same markup the ongoing-plan rows and the payment page use -- every
// length inside it is a fraction of --s, so one mark serves 32px, 56px and
// 150px with no second copy and no second set of keyframes.
function teamLoadingHtml(){ return '<div class="list-loading">' + MINI_RING_LOADER + '</div>'; }
// The boot screen's own three-ring mark, reused small wherever a section
// needs an in-app "loading" indicator (Owner: "l need the other start up
// loader to be in navigation of loading so it will be smaller even") --
// same .ring-arc/ringSweep CSS, sized down via .mini-ring-loader. Carries
// its own #miniRingGrad def (same stops as the boot screen's #ringGrad)
// rather than pointing at that one -- see the CSS comment above
// .mini-ring-loader for why: a paint-server def only resolves reliably
// while its own ancestor isn't display:none, and #loadingScreen usually is.
var MINI_RING_LOADER = '<svg class="mini-ring-loader" viewBox="0 0 120 120" aria-hidden="true">'
  + '<defs><linearGradient id="miniRingGrad" x1="24" y1="104" x2="96" y2="16" gradientUnits="userSpaceOnUse">'
  + '<stop offset="0%" stop-color="#ff3b44"/><stop offset="55%" stop-color="#e30613"/><stop offset="100%" stop-color="#ffb000"/>'
  + '</linearGradient></defs>'
  + '<circle class="ring-arc ring-arc-1" cx="60" cy="60" r="52" pathLength="100"/>'
  + '<circle class="ring-arc ring-arc-2" cx="60" cy="60" r="45" pathLength="100"/>'
  + '<circle class="ring-arc ring-arc-3" cx="60" cy="60" r="38" pathLength="100"/>'
  + '</svg>';
function maskPhone(phone){
  const s = String(phone||'').replace(/\D/g,'');
  if (s.length < 7) return phone || '';
  // "756****0296" -- Team.dc.html's own shape: a few leading digits, four
  // stars, the last four. Enough to recognise your own referral, not enough
  // to be a usable number.
  return s.slice(0, s.length - 7) + '****' + s.slice(-4);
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
  if (!members.length) { box.innerHTML = '<div class="list-empty reveal-in">No members at this level yet.</div>'; return; }
  // Owner: "a profile logo like one uploaded from admin, number and active
  // or inactive nothing else to put" -- a deliberate strip-down of the
  // richer Team.dc.html mockup card (amount/joined-date/footer) this list
  // used to carry. Every member is still deliberately anonymous (the phone
  // is masked, so one member cannot harvest another's number) -- only what
  // was actually asked for renders now.
  //
  // Same chain as the Account profile card, so uploading a Brand logo once
  // lands here too: the uploaded logo, else the wordmark. The alternating
  // gradient stays as the backdrop behind both.
  const avatar = STATE.brandLogo
    ? `<img src="${esc(STATE.brandLogo)}" alt="" onerror="this.outerHTML=brandTextMark(44)">`
    : brandTextMark(44);
  box.innerHTML = '<div class="reveal-in">' + members.map((m,idx) => `
  <div class="team-member">
    <div class="top">
      <div class="avatar" style="background:${idx % 2 ? 'linear-gradient(135deg,#ffb000,#e30613)' : 'var(--choco-grad)'};">${avatar}</div>
      <div class="phone mono">${esc(maskPhone(m.phone))}</div>
      <span class="status-pill ${m.active ? 'active' : 'inactive'}">${m.active ? 'Active' : 'Inactive'}</span>
    </div>
  </div>`).join('') + '</div>';
}

// ── NETWORK (owner's 3rd mockup round) ──
// Combines what used to be two separate tabs (Referral: code/link/rates;
// Team: stats/level-switcher/member list) into the one screen the mockup
// shows. renderTeam()/paintTeam()/switchTeamLevel() above are UNCHANGED and
// still back the old 'team' nav entry (still reachable while the bottom nav
// is still 6 tabs, not yet the mockup's 4) -- this reuses their same data
// (STATE.teamStats, STATE.teamMembers, /team/members) rather than
// duplicating the fetch logic, and reuses maskPhone()/joinedStamp() as-is.
var _earningsHidden = (function(){ try { return localStorage.getItem('chocoEarnHidden') === '1'; } catch (_) { return false; } })();
window.toggleEarningsVisibility = function(){
  _earningsHidden = !_earningsHidden;
  try { localStorage.setItem('chocoEarnHidden', _earningsHidden ? '1' : '0'); } catch (_) {}
  const amt = document.getElementById('netEarnAmt');
  if (amt) amt.textContent = _earningsHidden ? cur() + ' ••••••' : fmtUGX(Number((STATE.teamStats || {}).teamCommission) || 0);
  const eye = document.getElementById('netEarnEyeBtn');
  if (eye) eye.innerHTML = _earningsHidden ? ICONS.eyeOff : ICONS.eyeOpen;
};
async function renderNetwork(){
  const hadCache = !!STATE.teamStats;
  const shareReady = refreshShareHost();
  if (hadCache) paintNetwork();
  else $('pageHost').innerHTML = '<div style="min-height:55vh;display:flex;align-items:center;justify-content:center;">' + MINI_RING_LOADER + '</div>';
  const [r] = await Promise.all([api('/team/stats'), shareReady]);
  if (r.status === 'success') STATE.teamStats = r;
  else if (!hadCache) STATE.teamStats = { referralCode:'', commRates:{l1:27,l2:2,l3:1}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamCommission:0, teamDeposits:0 };
  if (STATE.page !== 'network') return;
  paintNetwork();
}
// Client-side mirror of the server's own tsMillis() -- createdAt arrives as
// an ISO string (see server.js's Date -> JSON serialization), and this file
// has no existing "parse either shape" helper for it outside joinedStamp(),
// which returns a formatted STRING, not a sortable number.
function paintNetwork(){
  const t = STATE.teamStats || { referralCode:'', commRates:{l1:27,l2:2,l3:1}, team:{l1:0,l2:0,l3:0}, totalTeam:0, teamCommission:0, teamDeposits:0 };
  const rates = t.commRates || {};
  const a = STATE.account || {};
  const code = a.referralCode || t.referralCode || '';
  // Owner: "l wanted my link to look like .../share.html?v=<timestamp>&code=<code>".
  // share.html is a literal copy of this app's own index.html (see
  // build-core.js), so it boots identically and reaches captureReferralFromUrl()'s
  // new `code` branch. `v` is a fresh Unix-seconds timestamp on every paint of
  // this screen (not a fixed build version) -- it's never read by the app
  // itself, its only job is making each rendered link a slightly different
  // URL so a link-preview cache (WhatsApp, Telegram, etc.) can't quietly
  // reuse a stale preview from an earlier share.
  const link = code ? `${shareOrigin()}/code=${encodeURIComponent(code)}` : '';
  const earnText = _earningsHidden ? cur() + ' ••••••' : fmtUGX(Number(t.teamCommission) || 0);
  const html = `
<div class="member-page-title">Network</div>
<div class="net-simple">
  <section class="net-section net-invite-section">
    <div class="net-section-title">Invite</div>
  <div class="net-invite-line">
    <div><span>Invitation code</span><b class="mono">${esc(code || '—')}</b></div>
    <button onclick="copyText('${esc(code)}')" aria-label="Copy invitation code">${ICONS.copy}</button>
  </div>
  <div class="net-invite-line">
    <div><span>Invitation link</span><b class="net-link">${esc(link || '—')}</b></div>
    <button onclick="copyText('${esc(link)}')" aria-label="Copy invitation link">${ICONS.copy}</button>
  </div>
  </section>

  <section class="net-section">
    <div class="net-section-title">Team</div>
  <div class="net-levels">
    <div><b class="mono">${(t.team && t.team.l1) || 0}</b><span>Level 1</span><small>${rates.l1 != null ? rates.l1 : 27}%</small></div>
    <div><b class="mono">${(t.team && t.team.l2) || 0}</b><span>Level 2</span><small>${rates.l2 != null ? rates.l2 : 2}%</small></div>
    <div><b class="mono">${(t.team && t.team.l3) || 0}</b><span>Level 3</span><small>${rates.l3 != null ? rates.l3 : 1}%</small></div>
  </div>
  </section>

  <section class="net-section net-earn-section">
    <div class="net-section-title">Earnings</div>
  <div class="net-earn-simple">
    <div>
      <span>Referral earnings</span>
      <b class="mono" id="netEarnAmt">${esc(earnText)}</b>
    </div>
    <div class="net-earn-actions">
      <button id="netEarnEyeBtn" onclick="toggleEarningsVisibility()" aria-label="Show or hide earnings">${_earningsHidden ? ICONS.eyeOff : ICONS.eyeOpen}</button>
      <button onclick="openAllReferralsSheet()">View team</button>
    </div>
  </div>
  </section>

  ${taskCenterHtml(t)}
</div>
<div style="height:20px;"></div>`;
  $('pageHost').innerHTML = '<div class="reveal-in">' + html + '</div>';
}

function taskCenterCardsHtml(type, progress, milestones){
  const isDeposit = type === 'deposit';
  return (milestones || []).filter(m => m.type === type).map(m => {
    const target = Number(m.target) || 0;
    const current = Number(progress) || 0;
    const targetText = isDeposit ? fmtUGX(target) : String(target);
    const currentText = isDeposit ? fmtUGX(current) : String(current);
    const label = isDeposit ? 'Team recharge' : 'Level 1 active referrals';
    const button = m.claimed
      ? '<button class="secondary-button" disabled style="min-width:88px;padding:10px 12px;opacity:.72;">Claimed</button>'
      : m.achieved
        ? `<button class="primary-button" onclick="claimTaskCenterReward('${type}',${target},this)" style="min-width:88px;padding:10px 12px;">Claim</button>`
        : '<button class="secondary-button" disabled style="min-width:88px;padding:10px 12px;opacity:.62;">Claim</button>';
    return `<article class="task-center-card">
      <div class="task-card-top"><span class="task-card-kind">${label}</span><b class="mono task-card-reward">${fmtUGX(Number(m.reward) || 0)}</b></div>
      <div class="task-card-target">${targetText}</div>
      <div class="task-card-bottom"><span class="task-card-progress">Progress: ${currentText} / ${targetText}</span>${button}</div>
    </article>`;
  }).join('');
}
function taskCenterHtml(t){
  const l1 = Number(t.l1ActiveCount) || 0;
  const deposits = Number(t.teamDeposits) || 0;
  return `<section id="taskCenter" class="task-center">
    <div class="task-center-heading"><div><div class="net-section-title">Task Center</div><b>Earn from team progress</b></div></div>
    <p class="task-center-note">Referral tasks unlock only after your direct Level 1 referral recharges. Every completed task is claimable once.</p>
    <div class="task-category"><div class="task-category-title">Referral tasks</div><div class="task-center-grid">${taskCenterCardsHtml('count', l1, t.milestones)}</div></div>
    <div class="task-category"><div class="task-category-title">Recharge tasks</div><div class="task-center-grid">${taskCenterCardsHtml('deposit', deposits, t.milestones)}</div></div>
  </section>
`;
}
window.openTaskCenter = function(){
  const el = $('taskCenter');
  if (el) el.scrollIntoView({ behavior:'smooth', block:'start' });
};
window.claimTaskCenterReward = async function(type, target, btn){
  if (btn && btn.disabled) return;
  const prior = btn && btn.textContent;
  if (btn) { btn.disabled = true; btn.textContent = 'Claiming…'; }
  const r = await api('/team/milestone/claim', { method:'POST', body:JSON.stringify({ type, target }) });
  if (r.status !== 'success') {
    if (btn) { btn.disabled = false; btn.textContent = prior || 'Claim'; }
    notify(r.message || 'Could not claim that reward');
    return;
  }
  const fresh = await api('/team/stats');
  if (fresh.status === 'success') STATE.teamStats = fresh;
  if (STATE.page === 'network') paintNetwork();
  notify(r.message || 'Reward added to your wallet');
};

window.openAllReferralsSheet = function(){
  openSheet('All Referrals', `
<div class="lv-switcher" style="margin-bottom:14px;">
  <button class="lv on" data-level="1" onclick="switchTeamLevel(1)">Level 1</button>
  <button class="lv" data-level="2" onclick="switchTeamLevel(2)">Level 2</button>
  <button class="lv" data-level="3" onclick="switchTeamLevel(3)">Level 3</button>
</div>
<div id="teamMembersBox">${teamLoadingHtml()}</div>`);
  switchTeamLevel(1);
};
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
var COPY_CLIP = ICONS.copy;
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
    .then(() => flashCopied(btn))
    // A failure has nothing visible to show for itself, so it still needs
    // saying -- and that is exactly what the alert card is for.
    .catch(() => notify('Could not copy'));
}
// The button is taken from the event rather than passed in by every call site:
// the markup already routes through onclick, so `this` is the control that was
// tapped, and no template needs editing to opt in.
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

// ── ACCOUNT ──
// Account.dc.html: a profile card (admin logo, member ID, phone, wallet
// balance, Deposit/Withdraw) sitting above a plain white SETTINGS list and
// a black Log Out button. Deliberately NOT Snow's coloured card matrix --
// see CLAUDE.md's "Structural differences from Snow".
//
// The wallet balance lives HERE, not on Home (the mockups put it on this
// screen only), which is why patchHomeBalances()'s live tick targets
// #acctWallet.
// New Account/Network row style (owner's mockups): a coloured CIRCLE with a
// real SVG glyph, not settingRowHtml()'s coloured SQUARE + Choco raster PNG.
// Kept as its own helper rather than changing settingRowHtml() in place --
// that one still backs whatever of the old settings list isn't part of the
// new Account screen (nothing, as of this round, but changing a shared
// helper's visual contract under call sites this file isn't touching today
// is exactly the kind of change that should be its own deliberate pass).
function acctRowHtml(svgIcon, colorClass, title, sub, onclick){
  return `
  <button class="acct-row" onclick="${onclick}">
    <span class="ar-ic ${colorClass}">${svgIcon}</span>
    <span class="txt"><span class="t1">${title}</span><span class="t2">${sub}</span></span>
    ${ICONS.chevronRight}
  </button>`;
}
function acctGridCardHtml(iconName, title, onclick){
  return '<button class="acct-grid-card" onclick="' + onclick + '">' +
    '<span class="acct-grid-icon">' + suppliedMemberIcon(iconName) + '</span>' +
    '<span class="txt"><span class="t1">' + title + '</span></span>' +
  '</button>';
}
function acctListCardHtml(iconName, title, onclick){
  const icon = iconName === 'accountRules' ? ICONS.rulesGavel : suppliedMemberIcon(iconName);
  return '<button class="acct-list-card" onclick="' + onclick + '">' +
    '<span class="acct-list-icon">' + icon + '</span>' +
    '<span class="acct-list-label">' + title + '</span>' + ICONS.chevronRight +
  '</button>';
}
// Same acct-list-card shell as acctListCardHtml(), but the icon is a real
// <img> against the app's own uploaded icon (/public/app-icon-192.png) --
// suppliedMemberIcon()'s named CSS-mask icons only cover fixed artwork, not
// an admin-replaceable photo. Owner: "app icon will be uploaded from admin
// panel" -- promptInstallApp() is the existing PWA-install trigger, unchanged.
// The <img> has an onerror fallback to a generic download glyph, same
// pattern renderAccount()'s own accountBrandLogo/accountBrandFallback pair
// uses just above -- API_BASE is still the VPS's bare-HTTP address (see
// CLAUDE.md's "Hosting" section), which this page's own CSP img-src
// (deliberately kept self/data/blob/https-only, not loosened for this one
// icon -- see test-csp-runtime.py's own note) will refuse to load until the
// real HTTPS domain cutover, so the icon degrades instead of showing broken.
function downloadAppRowHtml(){
  return '<button class="acct-list-card" onclick="promptInstallApp()">' +
    '<span class="acct-list-icon">' +
      '<img src="' + API_BASE + '/public/app-icon-192.png" alt="" style="width:34px;height:34px;border-radius:9px;object-fit:cover;" onerror="this.style.display=\'none\';var f=this.nextElementSibling;if(f)f.style.display=\'flex\';">' +
      '<span class="download-app-fallback" style="display:none;width:40px;height:40px;align-items:center;justify-content:center;">' + ICONS.downloadApp + '</span>' +
    '</span>' +
    '<span class="acct-list-label">Download App</span>' + ICONS.chevronRight +
  '</button>';
}
function settingRowHtml(icon, title, sub, onclick){
  const rowIcons = {
    download: ICONS.download,
    wallet: ICONS.walletLg,
    turntable: ICONS.wheel,
    balance: ICONS.docLg,
    messages: ICONS.envelope,
    loginpw: ICONS.lock,
    tradepw: ICONS.keyIcon,
    language: ICONS.globe || ICONS.gear
  };
  return `
  <button class="setting-row" onclick="${onclick}">
    <span class="sq ic-${icon}">${rowIcons[icon] || ICONS.gear}</span>
    <span class="txt"><span class="t1" style="display:block;">${title}</span><span class="t2" style="display:block;">${sub}</span></span>
    <svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 6l6 6-6 6"></path></svg>
  </button>`;
}
window.openSecuritySettingsSheet = function(){
  openChangeLoginPasswordSheet();
};
// Rebuilt to the owner's Account mockup -- a profile card over a refinery
// photo (the account screen's own 'profilecard' image slot was removed by
// the owner -- see server.js's CHOCO_IMAGE_SLOTS comment -- so the card
// falls back to the shared auth-hero photo via .acct-card's own
// --acct-card-image default) and a plain row list with coloured-circle SVG
// icons replacing the old settings list's coloured squares + Choco raster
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
async function renderAccount(){
  const a = STATE.account || {};
  const html = `
<div class="account-page" style="padding:0 10px;">
  <div class="member-page-title">Profile</div>
  <div class="acct-card">
    <div class="acct-avatar">
      <span id="accountBrandFallback" class="acct-avatar-fallback" style="display:${STATE.brandLogo ? 'none' : 'flex'}">${ICONS.peopleGroup}</span>
      <img id="accountBrandLogo" class="acct-avatar-logo" alt=""${STATE.brandLogo ? ` src="${esc(STATE.brandLogo)}"` : ''} style="display:${STATE.brandLogo ? 'block' : 'none'}" onerror="this.style.display='none';var f=document.getElementById('accountBrandFallback');if(f)f.style.display='flex'">
    </div>
    <div class="acct-idbox">
      <div class="acct-phone-row">${esc(formatPhoneDisplay(a.phone))}</div>
    </div>
  </div>
  <div class="account-money-actions">
    <button class="account-money-action" onclick="openDepositSheet()"><span>${suppliedMemberIcon('deposit')}</span>Recharge</button>
    <button class="account-money-action" onclick="openWithdrawSheet()"><span>${suppliedMemberIcon('withdraw')}</span>Withdraw</button>
  </div>
  <div class="account-action-list">
    ${acctListCardHtml('accountWallet', 'Bind bank card', 'openWalletSheet()')}
    ${acctListCardHtml('accountStatement', 'Transaction Statement', "openTransactionStatement('income')")}
    ${ttAccountRowHtml()}
    ${acctListCardHtml('accountGift', 'Redeem Gift', 'openChestSheet()')}
    ${acctListCardHtml('accountRules', 'Rules and Regulations', 'openRulesSheet()')}
    ${acctListCardHtml('accountSecurity', 'Security Settings', 'openChangeLoginPasswordSheet()')}
    ${acctListCardHtml('support', 'Support', 'openSupportSheet()')}
    ${acctListCardHtml('accountAbout', 'About Us', 'openAboutSheet()')}
    ${downloadAppRowHtml()}
  </div>
  <button class="logout-btn-v2" onclick="doLogout()">${ICONS.logoutArrow} Log Out</button>
  <div style="height:20px;"></div>
</div>`;
  $('pageHost').innerHTML = '<div class="reveal-in">' + html + '</div>';
}
// "+256 742 730 382" -- the shape the mockups show, from whatever the
// server stored (0742730382 / 256742730382 / +256742730382 all normalise).
// The dialling code is the region's; the 3-3-3 grouping is applied only to
// a 9-digit local number, so a country with a different length gets its
// digits printed whole rather than half-grouped.
function formatPhoneDisplay(phone){
  let d = String(phone || '').replace(/\D/g, '');
  if (!d) return '';
  const dc = dial();
  if (d.slice(0, dc.length) === dc && d.length > localLen()) d = d.slice(dc.length);
  if (!keepsLeadZero()) d = d.replace(/^0+/, '');
  const groups = d.length === 9 ? d.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3')
    : d.length === 10 ? d.replace(/(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/, '$1 $2 $3 $4 $5') : d;
  return dialPlus() + ' ' + groups;
}

// ── WALLET (Wallet.dc.html) ──
// Multiple saved payout accounts, shown as a list (owner: "make when one can
// add multiple banks"). This REVERSES an earlier round's deliberate choice
// to bind exactly one wallet, collapsing every save down to the newest --
// /bank/save and /withdraw/request never actually enforced that limit
// server-side (a withdrawal has always resolved its destination by looking
// up whichever saved bankAccounts row matches the network/phone the client
// sent, not "the one bound wallet"), so lifting it client-side needed no
// server change at all. "Edit Wallet"/the add form is unchanged; saving now
// simply adds another row instead of deleting every other one first.
var _walletEditing = false;
window.openWalletSheet = async function(){
  const hadCache = Array.isArray(STATE.bankAccounts);
  _walletEditing = hadCache ? !(STATE.bankAccounts || []).length : false;
  openSheet('Wallet', hadCache ? '' : '<div class="list-empty">Loading&hellip;</div>');
  if (hadCache) renderWalletSheet();
  // Fetched alongside the bound-wallet list, not awaited together with it --
  // a slow/failed bank list must never hold up showing the existing wallet
  // (or the empty-state add form); it only widens the provider picker once
  // it lands. Cached on STATE for the lifetime of the tab, same as
  // products/settings -- this rarely changes and re-fetching on every
  // sheet open buys nothing.
  const r = await api('/bank/list');
  if (r.status === 'success') STATE.bankAccounts = r.accounts;
  else if (!hadCache) STATE.bankAccounts = [];
  if (!hadCache) {
    _walletEditing = !(STATE.bankAccounts || []).length;
    if (_openSheetTitle === 'Wallet') renderWalletSheet();
  } else if (!_walletEditing && _openSheetTitle === 'Wallet') {
    // A linked-wallet display has no focused input to destroy, so it is safe
    // to refresh. When the add form is visible, do NOT repaint it under the
    // member's finger: replacing #walPhone after focus is exactly what makes
    // Android's keyboard appear late or fail to stay open.
    renderWalletSheet();
  }
};
function currentWallet(){ return (STATE.bankAccounts || [])[0] || null; }
// The only two mobile-money names this app has ever offered -- anything
// else in a `network` field is a bank name, validated as real (against
// MarzPay's own live list) at the moment it was bound. No client-side list
// membership check needed to tell the two apart; this one distinction is
// definitional, not a lookup.
// Owner: "put Wave only in all". A withdrawal account is a Wave wallet (a phone number). MTN / Airtel are still read as wallets
// so an account saved long ago still displays.
function payoutProviders(){ return (REGION && REGION.payoutProviders && REGION.payoutProviders.length) ? REGION.payoutProviders : ['Wave']; }

function isMobileMoneyNetwork(network){ return network === 'Wave' || network === 'MTN Mobile Money' || network === 'Airtel Money'; }
function maskedTail(phone){
  const d = String(phone || '').replace(/\D/g, '');
  return d ? '****' + d.slice(-4) : '****';
}
function walletCardHtml(w){
  const provider = w && w.network ? String(w.network).replace(/\s*(Mobile )?Money$/i, '') : 'Mobile Money';
  return `<div class="wallet-card"><div class="wallet-kicker">Payout Wallet</div>
    <div class="num"${w ? '' : ' style="font-size:18px"'}>${w ? esc(walletDestDisplay(w)) : 'No payout wallet linked'}</div>
    <div class="wallet-meta">
      ${w ? `<div class="meta-item"><span>Account holder</span><b>${esc(String(w.holder || '').toUpperCase())}</b></div>` : ''}
      <div class="meta-item"><span>Network</span><b>${w ? esc(provider) : '—'}</b></div>
    </div></div>`;
}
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
function walletPlainRowHtml(w){
  if (!w) return '';
  const network = String(w.network || 'Mobile Money').replace(/\s*(Mobile )?Money$/i, '') || 'Mobile Money';
  return `
  <div class="wallet-plain-row">
    <div class="wallet-plain-copy">
      <div class="wallet-plain-number mono">${esc(walletDestDisplay(w))}</div>
      <div class="wallet-plain-name">${esc(String(w.holder || '').toUpperCase())}</div>
      <div class="wallet-plain-network" data-no-i18n>${esc(network)}</div>
    </div>
    <button class="wallet-delete" type="button" onclick="deleteWallet('${esc(w.id)}')" aria-label="Delete payout wallet">${ICONS.trash}</button>
  </div>`;
}
function renderWalletSheet(){
  const w = currentWallet();
  // Owner: "add all supported banks so withdrawals will also be processed
  // through banks... mtn and airtel will also be there." Banks are appended
  // after the two mobile-money options, not in place of them -- fetched
  // live by openWalletSheet() and cached on STATE.supportedBanks; empty
  // until that lands (or if MarzPay's bank-transfer product isn't
  // reachable/subscribed), in which case the picker just shows the two
  // mobile-money options exactly as it always has.
  if (w && !_walletEditing) {
    // One row per saved wallet, not just the first -- walletPlainRowHtml()'s
    // own delete button already worked per-row, it just never had more than
    // one row to act on before this round. "Add another wallet" reuses the
    // exact same add-form toggleWalletEdit() already drives.
    const rows = (STATE.bankAccounts || []).map(walletPlainRowHtml).join('');
    const addBtn = '<button class="btn-bind" type="button" style="margin:6px 0 0;" onclick="toggleWalletEdit(true)">+ Add another wallet</button>';
    $('sheetBody').innerHTML = '<div class="wallet-minimal reveal-in">' + rows + addBtn + '</div>';
    return;
  }
  // Only prefill when this IS still the old single-wallet "edit my one
  // wallet" case (no saved wallets yet, or the account was JUST deleted
  // down to none). "+ Add another wallet" also lands here now that Choco
  // allows saving more than one, but that's a genuinely NEW entry, not an
  // edit of an existing row -- prefilling it with the first saved wallet's
  // own details would read as if adding a duplicate of it by accident.
  const prefill = (STATE.bankAccounts || []).length ? null : w;
  const editingBank = prefill && !isMobileMoneyNetwork(prefill.network);
  $('sheetBody').innerHTML = `<div class="wallet-minimal reveal-in">
    <div class="wallet-add-form" id="walFormGroup">
      <div class="wallet-line-field">${payoutProviders().length > 1
        ? '<select id="walProvider" data-no-i18n>' + payoutProviders().map(n => '<option value="' + esc(n) + '"' + (prefill && prefill.network === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('') + '</select>'
        : '<input id="walProvider" type="text" readonly value="' + esc(payoutProviders()[0]) + '" data-no-i18n>'}</div>
      <div class="wallet-line-field">
        <input id="walPhone" type="${editingBank ? 'text' : 'tel'}" inputmode="${editingBank ? 'text' : 'numeric'}" autocomplete="${editingBank ? 'off' : 'tel'}" enterkeyhint="next" placeholder="${editingBank ? 'Account number' : 'Phone number'}" value="${prefill ? esc(walletDestDisplay(prefill)) : ''}" oninput="handleWalDestInput(this)">
      </div>
      <div class="wallet-line-field"><input id="walHolder" type="text" autocomplete="name" enterkeyhint="done" placeholder="Account holder name" value="${prefill ? esc(prefill.holder || '') : ''}"></div>
      <button class="primary-button wallet-save" id="walSaveBtn" onclick="submitWallet()">Save</button>
    </div>
    <div id="walOtpGroup" style="display:none;">
      <div class="wallet-line-field"><input id="walOtp" type="tel" inputmode="numeric" maxlength="6" placeholder="6-digit code" autocomplete="one-time-code"></div>
      <div class="wallet-otp-actions">
        <button type="button" onclick="cancelWalletOtp()">Back</button>
        <button class="primary-button" id="walConfirmBtn" onclick="confirmWalletOtp()">Confirm</button>
      </div>
      <a href="#" id="walResendBtn" onclick="submitWallet();return false;">Resend code</a>
    </div>
  </div>`;
}
window.toggleWalletEdit = function(on){ _walletEditing = !!on; _walletPending = null; _walletOtpId = null; renderWalletSheet(); };
// The one oninput handler for #walPhone regardless of what is currently
// selected -- checks the CURRENT provider each keystroke rather than
// needing pickProvider() to swap handlers. Mobile money still gets the
// digit-only, region-length-capped treatment sanitizePhoneInput() already
// did; a bank account number gets neither (owner: "some bank account
// exceed character limit so no capping of characters please") -- just
// trimmed of accidental whitespace, everything else passed through as typed.
window.handleWalDestInput = function(el){
  if (isMobileMoneyNetwork(($('walProvider') || {}).value)) { sanitizePhoneInput(el); return; }
  if (/\s/.test(el.value)) el.value = el.value.replace(/\s+/g, '');
};
// Adding/changing the payout wallet used to always require an OTP first
// (prove it's really the account holder, sent to THEIR OWN phone on file,
// never to the wallet number being entered above). Owner: "remove otp on
// withdrawal bank account... it should be optional" -- now admin-controlled
// via STATE.settings.bankOtpRequired (default off, see server.js). Off:
// submitWallet() saves straight away. On: same two-phase OTP flow as
// before, kept in these two closure vars rather than re-rendering the sheet
// between them -- a re-render would wipe whatever the member just typed
// into walProvider/walPhone/walHolder.
var _walletPending = null;
var _walletOtpId = null;
window.submitWallet = async function(){
  const network = $('walProvider').value;
  const phone = $('walPhone').value;
  const holder = $('walHolder').value.trim();
  // Mobile money keeps its own digit-count check; a bank account number is
  // never phone-shaped, so it only needs to be present and a plausible
  // length -- never capped tighter than that (see handleWalDestInput()'s
  // own comment for why), the server does the real validation against
  // MarzPay before this is ever saved.
  if (isMobileMoneyNetwork(network)) {
    if (String(phone).replace(/\D/g, '').length < 9) return notify('Enter a valid wallet account number.');
  } else if (String(phone).trim().length < 4) {
    return notify('Enter a valid bank account number.');
  }
  if (!holder) return notify('Enter the account holder name.');
  const btn = $('walSaveBtn');
  // A code step only exists when OTP is on AND the payout-account option is
  // on; turning OTP off just removes the code request, saving is unchanged.
  if (!otpVerificationEnabled() || !(STATE.settings || {}).bankOtpRequired) {
    btn.disabled = true; btn.textContent = 'Saving…';
    const r = await post('/bank/save', { holder, network, phone });
    btn.disabled = false; btn.textContent = 'Submit';
    if (r.status !== 'success') return notify(r.message || 'Could not save your wallet.');
    return finishWalletSave();
  }
  btn.disabled = true; btn.textContent = 'Sending code…';
  const d = await post('/auth/otp/send', { purpose: 'bank' });
  btn.disabled = false; btn.textContent = 'Submit';
  if (d.status !== 'success') return notify(d.message || 'Could not send a verification code.');
  _walletPending = { holder, network, phone };
  _walletOtpId = d.otpId;
  const otpInput = $('walOtp'); if (otpInput) otpInput.value = '';
  const formGroup = $('walFormGroup'), otpGroup = $('walOtpGroup');
  if (formGroup) formGroup.style.display = 'none';
  if (otpGroup) otpGroup.style.display = '';
  startOtpResendCooldown('walResendBtn', 30, 'Resend code');
};
window.cancelWalletOtp = function(){
  _walletPending = null; _walletOtpId = null;
  const formGroup = $('walFormGroup'), otpGroup = $('walOtpGroup');
  if (otpGroup) otpGroup.style.display = 'none';
  if (formGroup) formGroup.style.display = '';
};
window.confirmWalletOtp = async function(){
  if (!_walletPending || !_walletOtpId) return cancelWalletOtp();
  const code = ($('walOtp').value || '').trim();
  if (!/^\d{6}$/.test(code)) return notify('Enter the 6-digit code sent to your phone.');
  const btn = $('walConfirmBtn');
  btn.disabled = true; btn.textContent = 'Verifying…';
  const v = await post('/auth/otp/verify', { otpId: _walletOtpId, code });
  if (v.status !== 'success') { btn.disabled = false; btn.textContent = 'Confirm'; return notify(v.message || 'Incorrect code.'); }
  btn.textContent = 'Saving…';
  const r = await post('/bank/save', Object.assign({}, _walletPending, { otpTicket: v.ticket }));
  btn.disabled = false; btn.textContent = 'Confirm';
  if (r.status !== 'success') return notify(r.message || 'Could not save your wallet.');
  _walletPending = null; _walletOtpId = null;
  await finishWalletSave();
};
// Shared tail of a successful /bank/save, whether it came from the OTP flow
// above or straight from submitWallet() when bankOtpRequired is off.
async function finishWalletSave(){
  // Just re-read the real list and show it -- Choco now allows saving more
  // than one wallet, so the old "delete every other row" collapse is gone.
  const fresh = await api('/bank/list');
  STATE.bankAccounts = fresh.status === 'success' ? fresh.accounts : (STATE.bankAccounts || []);
  _walletEditing = false;
  notify('Wallet saved');
  if (_openSheetTitle === 'Wallet') renderWalletSheet();
}
window.deleteWallet = function(id){
  if (!id) return;
  openSimpleConfirm('Delete wallet', 'Remove this payout number?', async () => {
    const r = await post('/bank/delete', { id });
    if (r.status !== 'success') { notify(r.message || 'Could not remove the wallet.'); return false; }
    STATE.bankAccounts = (STATE.bankAccounts || []).filter(x => x.id !== id);
    // Was unconditional -- correct back when a delete always emptied the
    // list entirely (Choco's old one-wallet rule), wrong now that deleting
    // ONE of several should return to the remaining list, not jump straight
    // into "add a new wallet". Same "editing only when genuinely empty"
    // rule openWalletSheet() itself already uses.
    _walletEditing = !(STATE.bankAccounts || []).length;
    if (_openSheetTitle === 'Wallet') renderWalletSheet();
    // The Withdraw screen may have had exactly this wallet selected --
    // clear a now-dangling selection so it falls back to whatever is left.
    if (_witSelectedWalletId === id) _witSelectedWalletId = null;
    return true;
  });
};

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
  _notifyOnClose = typeof onClose === 'function' ? onClose : null;
  $('notifyBg').classList.add('show');
  // Auto-dismisses on its own (a toast, not a dialog the member must
  // acknowledge) -- tapping it early still works via closeNotify() on the
  // card's own onclick, which clears this same timer first.
  if (_notifyTimer) clearTimeout(_notifyTimer);
  _notifyTimer = setTimeout(closeNotify, 1400);
};
window.closeNotify = function(){
  if (_notifyTimer) { clearTimeout(_notifyTimer); _notifyTimer = null; }
  $('notifyBg').classList.remove('show');
  const fn = _notifyOnClose;
  _notifyOnClose = null;
  if (fn) fn();
};

// ── TRANSACTION STATEMENT ──
// One professional statement surface. Categories stay horizontal at the top;
// no balance hero, avatar discs, record cards or separate deposit/withdraw/
// earnings screens.
var _statementCat = 'income';
var STATEMENT_INCOME_TYPES = new Set([
  'cashback','commission','team_reward','promocode','checkin','welcome_bonus',
  'mission_salary','mission_deposit_reward','turntable','spin','spin_bonus',
  'admin_credit'
]);
function statementCategoryMatch(cat, t){
  if (cat === 'deposit') return t.type === 'deposit';
  if (cat === 'withdraw') return t.type === 'withdraw';
  return STATEMENT_INCOME_TYPES.has(t.type);
}
function statementDescription(t){
  if (t.type === 'deposit') return 'Recharge';
  if (t.type === 'withdraw') return 'Withdraw';
  if (t.type === 'cashback') return 'Daily Income';
  if (t.type === 'commission') return 'Referral Commission';
  if (t.type === 'promocode') return 'Gift Code';
  if (t.type === 'checkin') return 'Check-in Reward';
  if (t.type === 'welcome_bonus') return 'Welcome Bonus';
  if (t.type === 'team_reward') return 'Team Reward';
  if (t.type === 'mission_salary') return 'Mission Salary';
  if (t.type === 'mission_deposit_reward') return 'Mission Reward';
  if (t.type === 'turntable' || t.type === 'spin' || t.type === 'spin_bonus') return 'Reward';
  if (t.type === 'admin_credit') return brandName() + ' Credit';
  return 'Transaction';
}
function statementStatus(t){
  const rawStatus = String(t.status || '').toLowerCase();
  const desc = String(t.description || '').toLowerCase();
  const raw = rawStatus + ' ' + desc;
  if (/fail|declin|reject|cancel|error/.test(raw)) return { text:'Failed', cls:'failed' };
  if (/pend|process|await|initiating/.test(raw)) return { text:'Pending', cls:'pending' };
  return { text:'Completed', cls:'completed' };
}
function statementDate(t){
  const d = String(t.date || '');
  const parts = d.split('/');
  const date = parts.length === 3 ? parts[1] + '/' + parts[0] + '/' + parts[2] : d;
  return (date + (t.time ? ' · ' + t.time : '')).trim();
}
function statementAmountText(t){
  const amt = recordsRowAmount(t);
  const sign = amt < 0 ? '−' : '+';
  return sign + fmtUGXCents(Math.abs(amt));
}
function renderStatement(){
  const body = $('statementBody');
  if (!body) return;
  const rows = (STATE.transactions || []).filter(t => statementCategoryMatch(_statementCat, t));
  if (!rows.length) {
    body.innerHTML = '<div class="statement-empty">No transactions in this category.</div>';
    return;
  }
  const footer = STATE.transactionsTruncated
    ? '<div class="statement-end">Showing your most recent transactions</div>'
    : '<div class="statement-end">End of statement</div>';
  body.innerHTML = rows.map(t => {
    const st = statementStatus(t);
    const amt = recordsRowAmount(t);
    return `
      <article class="statement-row">
        <div class="statement-meta">
          <span class="statement-id mono">${esc(t.statementId || t.id || '—')}</span>
          <span class="statement-date">${esc(statementDate(t))}</span>
        </div>
        <div class="statement-main">
          <div class="statement-desc">${esc(statementDescription(t))}</div>
          <div class="statement-amount ${amt < 0 ? 'out' : 'in'}">${esc(statementAmountText(t))}</div>
        </div>
        <div class="statement-status ${st.cls}">${st.text}</div>
      </article>`;
  }).join('') + footer;
}
window.switchStatementCategory = function(cat){
  if (!['income','deposit','withdraw'].includes(cat)) return;
  _statementCat = cat;
  const tabs = $('statementTabs');
  if (tabs) tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.cat === cat));
  renderStatement();
};
window.openTransactionStatement = async function(cat){
  _statementCat = ['income','deposit','withdraw'].includes(cat) ? cat : 'income';
  const hadCache = Array.isArray(STATE.transactions);
  openSheet('Transaction Statement', `
    <div class="statement-download-row">
      <button type="button" class="statement-download-btn" id="statementDownloadBtn" onclick="downloadStatementPdf()">${ICONS.download}<span>Download Statement</span></button>
    </div>
    <div class="statement-tabs" id="statementTabs">
      <button data-cat="income" class="${_statementCat==='income'?'on':''}" onclick="switchStatementCategory('income')">Income</button>
      <button data-cat="deposit" class="${_statementCat==='deposit'?'on':''}" onclick="switchStatementCategory('deposit')">Recharges</button>
      <button data-cat="withdraw" class="${_statementCat==='withdraw'?'on':''}" onclick="switchStatementCategory('withdraw')">Withdrawals</button>
    </div>
    <div class="statement-head" aria-hidden="true">
      <span>Transaction</span><span>Amount</span>
    </div>
    <div id="statementBody"></div>`);
  if (hadCache) renderStatement();
  else $('statementBody').innerHTML = '<div class="statement-empty">Loading statement…</div>';
  const r = await api('/transactions');
  if (r.status === 'success') {
    STATE.transactions = r.transactions;
    STATE.transactionsTruncated = !!r.truncated;
  } else if (!hadCache) {
    STATE.transactions = [];
  }
  if (_openSheetTitle === 'Transaction Statement') renderStatement();
};
// Owner: "put a server side advanced feature called download statement, so
// it downloads statement of the account as pdf." The PDF itself is built
// entirely server-side (GET /statement/pdf in server.js, via pdfkit) --
// this function only fetches the bytes and hands them to the browser. It
// deliberately does NOT go through api()/post(): those always call
// resp.json() on the response (see api()'s own comment on why -- every
// other endpoint in this app answers JSON), which would throw on a real
// PDF body. A raw fetch() with the same Bearer-token attachment api()
// does internally is used instead, and the response is read as a blob.
window.downloadStatementPdf = async function(){
  const btn = $('statementDownloadBtn');
  if (btn && btn.classList.contains('busy')) return; // already in flight
  if (btn) { btn.classList.add('busy'); }
  try {
    if (!(window.fbAuth && window.fbAuth.currentUser)) { notify('Please sign in again to download your statement.'); return; }
    const token = await window.fbAuth.currentUser.getIdToken();
    const resp = await fetch(API_BASE + '/statement/pdf', { headers: { Authorization: 'Bearer ' + token } });
    if (!resp.ok) {
      let msg = 'Could not generate your statement right now.';
      try { const j = await resp.json(); if (j && j.message) msg = j.message; } catch(_){}
      notify(msg);
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = brandName() + '-Statement.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Freed on a delay, not immediately: some browsers (notably older
    // Android WebViews) start the download/open handoff asynchronously
    // after click(), and revoking the URL too early can hand the file
    // picker a dead reference.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) {
    notify('Could not reach the server. Check your connection and try again.');
  } finally {
    if (btn) btn.classList.remove('busy');
  }
};
// Compatibility for post-withdraw flows and any stale call sites.
window.openBalanceRecordSheet = function(tab){
  const cat = tab === 'deposit' ? 'deposit' : tab === 'withdraw' ? 'withdraw' : 'income';
  return openTransactionStatement(cat);
};

// ── MESSAGES (MessagesList.dc.html / Messages.dc.html) ──
// Real inbox, backed by /messages (admin-authored broadcasts) with per-
// member read state. Snow has no equivalent -- see CLAUDE.md.
window.openMessagesSheet = async function(){
  const hadCache = Array.isArray(STATE.messages);
  openSheet('Messages', '<div id="msgBody"></div>');
  if (hadCache) renderMessagesList();
  else $('msgBody').innerHTML = '<div class="list-empty">Loading&hellip;</div>';
  const r = await api('/messages');
  if (r.status === 'success') STATE.messages = r.messages;
  else if (!hadCache) STATE.messages = [];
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
  if (!list.length) { box.innerHTML = '<div class="list-empty">No messages yet.</div>'; return; }
  box.innerHTML = '<div class="reveal-in">' + list.map((m, i) => `
    <button class="msg-row${m.read ? ' read' : ''}" onclick="openMessageDetail(${i})">
      <span class="av">C</span>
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
      <div class="av">C</div>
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
// Home's envelope button shows a dot while anything is unread. Kept in sync
// from whatever the last /messages fetch returned -- Home itself re-reads
// STATE.messages on every paint.
function unreadMessageCount(){ return (STATE.messages || []).filter(m => !m.read).length; }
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

// ── CHANGE LOGIN PASSWORD (ChangeLoginPassword.dc.html) ──
function pwLockSvg(){
  return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8c7f76" stroke-width="2" aria-hidden="true"><rect x="4" y="10" width="16" height="10" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3"></path></svg>`;
}
function pwFieldHtml(id, placeholder, pin){
  return `<div class="pw-field${pin ? ' pin' : ''}">${pwLockSvg()}<input id="${id}" type="password" placeholder="${placeholder}"${pin ? ' inputmode="numeric" maxlength="6" autocomplete="one-time-code"' : ' autocomplete="off"'}></div>`;
}
window.openChangeLoginPasswordSheet = function(){
  openSheet('Security Settings', `<div class="pw-form reveal-in">
    <div class="pw-form-heading"><span class="pw-heading-icon">${pwLockSvg()}</span><div><h3>Change login password</h3><p>Protect your ${esc(brandName())} account with a new password.</p></div></div>
    <div class="pw-form-fields">
    <label class="pw-label" for="lpOld">Current password</label>
    ${pwFieldHtml('lpOld', 'Enter old password')}
    <label class="pw-label" for="lpNew">New password</label>
    ${pwFieldHtml('lpNew', 'Enter new password')}
    <label class="pw-label" for="lpNew2">Confirm new password</label>
    ${pwFieldHtml('lpNew2', 'Re-enter new password')}
    </div>
    <button class="primary-button" id="lpSaveBtn" style="width:100%;height:54px;padding:0;font-size:17px;letter-spacing:.06em;" onclick="submitLoginPasswordChange()">SAVE LOGIN PASSWORD</button>
  </div>`);
};
window.submitLoginPasswordChange = async function(){
  const oldPass = $('lpOld').value;
  const newPass = $('lpNew').value;
  const confirm = $('lpNew2').value;
  if (!oldPass) return notify('Enter your current login password.');
  if (!newPass || newPass.length < 6) return notify('Your new password must be at least 6 characters.');
  if (newPass !== confirm) return notify('The two new passwords do not match.');
  if (newPass === oldPass) return notify('Your new password must be different from the old one.');
  const btn = $('lpSaveBtn');
  btn.disabled = true; btn.textContent = 'SAVING…';
  try {
    await window.fbChangePassword(phoneToEmail((STATE.account || {}).phone), oldPass, newPass);
    btn.disabled = false; btn.textContent = 'SAVE LOGIN PASSWORD';
    closeSheet({ fromAction: true });
    notify('Login password changed');
  } catch (e) {
    btn.disabled = false; btn.textContent = 'SAVE LOGIN PASSWORD';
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
// The 6-digit PIN that confirms withdrawals. Choco uses 6 digits where Snow
// used 5 -- server.js validates the same length on /account/transaction-pin/change.
window.openChangeTradePasswordSheet = function(){
  openSheet('Trade Password', `<div class="reveal-in" style="padding-top:22px;">
    <p class="pw-note">Your trade password is your 6-digit PIN used to confirm cash outs and other sensitive actions.</p>
    <div class="pw-head"><span class="bar"></span><span>Old Trade Password</span></div>
    ${pwFieldHtml('tpOld', 'Enter old 6-digit PIN', true)}
    <div class="pw-head"><span class="bar"></span><span>New Trade Password</span></div>
    ${pwFieldHtml('tpNew', 'Enter new 6-digit PIN', true)}
    <div class="pw-head"><span class="bar"></span><span>Confirm New Password</span></div>
    ${pwFieldHtml('tpNew2', 'Re-enter new 6-digit PIN', true)}
    <button class="primary-button" id="tpSaveBtn" style="width:100%;height:54px;padding:0;font-size:17px;letter-spacing:.06em;" onclick="submitTradePasswordChange()">SAVE TRADE PASSWORD</button>
  </div>`);
};
window.submitTradePasswordChange = async function(){
  const oldPin = $('tpOld').value.trim();
  const newPin = $('tpNew').value.trim();
  const confirm = $('tpNew2').value.trim();
  if (!/^\d{6}$/.test(oldPin)) return notify('Enter your current 6-digit trade password.');
  if (!/^\d{6}$/.test(newPin)) return notify('Your new trade password must be exactly 6 digits.');
  if (newPin !== confirm) return notify('The two new trade passwords do not match.');
  if (newPin === oldPin) return notify('Your new trade password must be different from the old one.');
  const btn = $('tpSaveBtn');
  btn.disabled = true; btn.textContent = 'SAVING…';
  const r = await post('/account/transaction-pin/change', { oldPin, newPin });
  btn.disabled = false; btn.textContent = 'SAVE TRADE PASSWORD';
  if (r.status !== 'success') return notify(r.message || 'Could not change your trade password.');
  closeSheet({ fromAction: true });
  notify('Trade password changed');
};

// ── TREASURE CHEST (Chest.dc.html / ChestSuccess.dc.html) ──
// The bouncing chest on Home opens this full screen: glowing ring, bouncing
// chest artwork, key field, OPEN CHEST. A valid key flashes the green
// full-screen win state with the amount won and the new balance.
window.openChestSheet = function(){
  openSheet('Gift Codes', `<div class="reveal-in gift-code-stage">
    <div class="gift-code-mark" aria-hidden="true">${GIFT_CODE_REFERENCE_SVG}</div>
    <h2>Redeem Gift Code</h2>
    <p class="sub">Enter a valid gift code to add its reward to your balance.</p>
    <div style="width:100%;">
      <div class="key-field"><input id="chestKey" type="text" placeholder="Enter gift code" maxlength="14" autocapitalize="off" autocomplete="off" spellcheck="false"></div>
      <button class="primary-button" id="chestOpenBtn" style="width:100%;height:54px;padding:0;font-size:16px;letter-spacing:.06em;" onclick="submitChestKey()">REDEEM CODE</button>
    </div>
  </div>`);
};
window.submitChestKey = async function(){
  // No case-forcing here -- /redeem matches case-insensitively via
  // codeLower now, so whatever case the member typed or pasted reaches
  // the server unchanged and still resolves to the same code.
  const raw = ($('chestKey').value || '').trim();
  // Owner named these two exactly: "so on 'please enter the treasure chest
  // key', 'wrong treasure chest password'."
  if (!raw) return notify('Please enter a gift code');
  const btn = $('chestOpenBtn');
  btn.disabled = true; btn.textContent = 'REDEEMING…';
  const r = await post('/redeem', { code: raw });
  btn.disabled = false; btn.textContent = 'REDEEM CODE';
  if (r.status !== 'success') return notify(r.message || 'That gift code could not be redeemed.');
  // Owner: "why does the congratulations card delay to appear when one has
  // claimed treasure code." Because it used to wait on TWO more round trips
  // after the redeem itself -- /account and the transactions cache -- purely
  // to print "New Balance". On a phone on mobile data with the backend cold,
  // that is seconds of nothing happening after a successful claim, which
  // reads as a failure.
  //
  // The credit is already confirmed by the time we are here, and the new
  // balance is simple arithmetic on a figure the app already holds, so the
  // card can open NOW. `walletBalance` comes back from /redeem itself where
  // the deployed backend sends it; the sum is the fallback for a backend
  // that has not been redeployed yet.
  const before = Number((STATE.account || {}).walletBalance) || 0;
  const reward = Number(r.reward) || 0;
  const after = Number.isFinite(Number(r.walletBalance)) && r.walletBalance !== null
    ? Number(r.walletBalance) : before + reward;
  if (STATE.account) STATE.account.walletBalance = after;
  closeSheet({ fromAction: true });
  // Owner: "remove this stuff completely, only just put a notify 'giftcode
  // redeemed successfully'." The old full-screen win card (Congratulations/
  // amount/live-counting balance/COLLECT, showChestWin() and friends) is
  // gone -- a redeemed code is now just this one toast, the same notify()
  // every other quick confirmation in this app already uses.
  notify('Giftcode redeemed successfully ✓');
  // Now catch the app up in the background.
  refreshAfterWin();
};
// The two network refreshes a win needs. Deliberately not awaited by its
// caller -- the toast above already told the member it worked, so nothing
// on screen is waiting on either result.
async function refreshAfterWin(){
  try {
    const acc = await api('/account');
    if (acc.status === 'success') STATE.account = acc.account;
    await refreshTransactionsCache();
    if (STATE.page === 'home') renderHome();
    if (STATE.page === 'account') renderAccount();
  } catch (_) { /* STATE.account is already correct from the redeem response */ }
}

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
function isAnyOverlayOpen(){
  return !!(_openSheetTitle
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
window.closeSheet = function(opts){
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open');
  unlockBodyScroll();
  _openSheetTitle = null;
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
  // opts.keepHistory: the caller is retiring several overlay entries itself
  // with one history.go(-n) -- see showPage(). Only that caller sets it.
  if (!(opts && opts.keepHistory) && history.state && history.state.sheet) history.back();
};
window.addEventListener('popstate', () => {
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
  $('sheetBg').classList.remove('show');
  document.body.classList.remove('sheet-open');
  unlockBodyScroll();
  _openSheetTitle = null;
  if (_aboutScrollObserver) { _aboutScrollObserver.disconnect(); _aboutScrollObserver = null; }
});

window.openInfoSheet = function(kind){
  if (kind === 'about') return openAboutSheet();
  if (kind === 'rules') return openRulesSheet();
  if (kind === 'help') return openHelpSheet();
  // No remaining caller passes any other kind -- openInfoSheet() itself has
  // zero callers left anywhere in this file (confirmed by grep), same as
  // when CLAUDE.md's own history first found it unreachable. Kept, not
  // deleted, as the generic fallback the three branches above grew out of.
  openSheet('Info', '');
};
// ── SUPPORT: THE GROUP ON HOME, A REAL PAGE UNDER ACCOUNT ──
//
// Owner: "introduce support instead of customer care, in account, so
// support will have a channel link for WhatsApp and customer service
// email... so it will be same on the home so it should remain as it is
// so email will be put so that when one taps support on home he goes to
// mail, and when one comes in account under support he sees channel link
// and support email plus working hours down."
//
// Two different destinations behind the one "Support" label on purpose:
// Home's tile is the fast path (one tap, straight to the member's mail
// app, no sheet in between); Account's is the full page, for someone who
// actually wants to see every way to reach support before picking one.
// This replaces the app's earlier "one link, no page" WhatsApp/Telegram
// shortcut -- that function (customerServiceUrl()/openCustomerService())
// had zero callers left once both tiles moved to these, so it's gone
// rather than left behind as dead code with nothing pointing at it.
window.openSupportGroup = function(){
  // Owner: Support on Home takes the member straight to the group he put in the admin panel.
  const s = STATE.settings || {};
  const url = String(s.telegramGroup || s.whatsappGroup || s.supportTelegram || '').trim();
  if (!url) return notify('Support group is not set up yet. Please try again later.');
  const w = window.open(url, '_blank', 'noopener');
  if (!w) window.location.href = url;
};
// Owner, on the first pass: "support page is too ugly and small tiny tab
// make good design and extract those icons so [thumbs-up] for email and
// WhatsApp channel or group" -- with a green WhatsApp glyph and a red
// envelope as reference. The old version was two thin .primary-button
// pills floating directly on the photo with no card under them at all,
// which is exactly what read as "tiny tab." Rebuilt as full-size rows
// matching .acct-list-card -- the same dark-glass card language Account
// (the screen this sheet is reached FROM) already uses everywhere else --
// each with its own big brand-colored circular icon badge (WhatsApp
// green, email the app's own red) instead of a flat button, so it reads
// as a real page rather than two afterthought links.
function supportRowHtml(kind, icon, title, sub, href){
  const target = kind === 'mail' ? '' : ' target="_blank" rel="noopener"';
  return `<a class="support-row" href="${esc(href)}"${target}>
    <span class="support-row-icon ${kind}">${icon}</span>
    <span class="support-row-txt"><span class="t1">${esc(title)}</span><span class="t2">${esc(sub)}</span></span>
    ${ICONS.chevronRight}
  </a>`;
}
window.openSupportSheet = function(){
  const s = STATE.settings || {};
  const rows = [];
  if (s.whatsappGroup) rows.push(supportRowHtml('whatsapp', ICONS.whatsapp, 'WhatsApp Channel', 'Chat with us', s.whatsappGroup));
  if (s.telegramGroup) rows.push(supportRowHtml('telegram', ICONS.telegram, 'Telegram Group', 'Join our group', s.telegramGroup));
  if (s.supportTelegram) rows.push(supportRowHtml('telegram', ICONS.telegram, 'Telegram Customer Service', 'Chat with an agent', s.supportTelegram));
  openSheet('Support', `<div class="reveal-in">
    ${rows.length ? rows.join('') : `<p style="line-height:1.6;color:var(--snow-muted);">${esc(t('Contact support for help with your account.'))}</p>`}
    ${s.supportHours ? `<div class="support-hours-card"><span class="support-hours-icon">${ICONS.clock}</span><span class="support-row-txt"><span class="t1">Support hours</span><span class="t2">${esc(s.supportHours)}</span></span></div>` : ''}
  </div>`);
};
// Help Centre banner + the two support links are lazy-fetched only when
// this page is actually opened (the banner can be a large embedded image,
// see getHelpBanner()'s own comment server-side), so the sheet paints
// immediately with just the links/text while the image streams in.
window.openHelpSheet = async function(){
  const s = STATE.settings || {};
  // subagent-audit-caught real bug: the admin Settings panel has had a
  // "WhatsApp group"/"WhatsApp contact" card (whatsappGroup/whatsappContact)
  // sitting right next to the working Telegram fields, saving successfully
  // with the same "leave blank to hide its button" copy -- but nothing here
  // ever read either field, so filling them in silently did nothing. Wired
  // in the same way as the Telegram links right below.
  const links = (s.telegramGroup ? `<a class="primary-button" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;" href="${esc(s.telegramGroup)}" target="_blank" rel="noopener">Telegram Group</a>` : '')
    + (s.supportTelegram ? `<a class="primary-button" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;background:var(--snow-ink);" href="${esc(s.supportTelegram)}" target="_blank" rel="noopener">Customer Service</a>` : '')
    + (s.whatsappGroup ? `<a class="primary-button" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;background:var(--snow-green);" href="${esc(s.whatsappGroup)}" target="_blank" rel="noopener">WhatsApp Group</a>` : '')
    + (s.whatsappContact ? `<a class="primary-button" style="display:block;text-align:center;text-decoration:none;box-sizing:border-box;background:var(--snow-green-deep);" href="${esc(s.whatsappContact)}" target="_blank" rel="noopener">WhatsApp Support</a>` : '');
  openSheet('Help Centre', `<div class="reveal-in">
    <div id="helpBannerWrap"></div>
    ${links ? `<div style="display:flex;flex-direction:column;gap:10px;margin-top:16px;">${links}</div>` : ''}
    <p style="white-space:pre-line;line-height:1.6;color:var(--snow-muted);margin-top:18px;font-size:13px;">${esc(s.supportHours ? 'Support hours: ' + s.supportHours : 'Contact support for help with your account.')}</p>
  </div>`);
  const r = await api('/public/help-banner');
  const wrap = $('helpBannerWrap');
  if (wrap && r.status === 'success' && r.image) {
    wrap.innerHTML = `<img src="${esc(r.image)}" style="width:100%;display:block;border-radius:0;" alt="">`;
  }
};
// Wraps an already-HTML-escaped block of About text in ONE
// <span class="reveal-word">.
//
// It used to be one span PER WORD, each with its own animation-delay, for a
// staggered word-by-word reveal. That animation was removed on request and
// .reveal-word is now opacity:1;transform:none -- so the split had stopped
// doing anything at all except breaking translation: the i18n sweep matches a
// WHOLE text node against the table, and a sentence chopped into fourteen
// one-word nodes matches nothing. That is exactly why find-untranslated.py
// reported "and", "of", "in", "you", "products", "daily" and "invest" as
// untranslated words on this screen.
//
// The class is KEPT, and deliberately: a stale `.reveal-word{opacity:0}` rule
// is what blanked this page once before, and test-visible-text.py's guard
// (exactly one rule, never opacity:0) only means something while something on
// the page still carries the class.
function revealWordsHtml(escapedText){
  return `<span class="reveal-word">${escapedText}</span>`;
}
// About page: an admin-authored ordered list of text/image blocks (see
// /public/about-content), rendered as an article and revealed block-by-
// block as the member scrolls (owner: "whenever one scrolls down, images
// and words I placed show animation").
let _aboutScrollObserver = null;
function articleLoadingHtml(){
  return '<div class="article-loading"><div class="article-ring-wrap">' + MINI_RING_LOADER
    + '<span class="ls-percent article-percent" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">0</span></div></div>';
}
function startArticleProgress(article){
  const value = article.querySelector('.article-percent');
  let percent = 0;
  const timer = setInterval(() => {
    if (!article.isConnected) { clearInterval(timer); return; }
    percent = Math.min(90, percent + (percent < 60 ? 3 : 1));
    value.textContent = percent;
    value.setAttribute('aria-valuenow', percent);
  }, 80);
  return () => {
    clearInterval(timer);
    if (!article.isConnected) return;
    value.textContent = '100';
    value.setAttribute('aria-valuenow', '100');
  };
}
window.openAboutSheet = async function(){
  const s = STATE.settings || {};
  openSheet('About ' + brandName(), `<div id="aboutArticle" class="reveal-in">${articleLoadingHtml()}</div>`);
  const article = $('aboutArticle');
  const finishLoading = startArticleProgress(article);
  const r = await api('/public/about-content');
  finishLoading();
  await new Promise(resolve => setTimeout(resolve, 100));
  const wrap = $('aboutArticle');
  if (wrap !== article) return; // sheet was closed or replaced before this resolved
  const blocks = (r.status === 'success' && Array.isArray(r.blocks) && r.blocks.length) ? r.blocks
    : [{ type: 'text', text: s.aboutText || (brandName() + ' lets you invest in a range of products with daily income and a 3-level referral program.') }];
  wrap.innerHTML = blocks.map(b => b.type === 'image'
    ? `<div class="scroll-reveal about-image about-block"><img src="${esc(b.image)}" style="width:100%;display:block;border-radius:0;" alt=""></div>`
    : `<div class="scroll-reveal about-block"><p style="white-space:pre-line;line-height:1.7;color:rgba(255,255,255,.90);">${revealWordsHtml(esc(b.text))}</p></div>`
  ).join('');
  if (_aboutScrollObserver) _aboutScrollObserver.disconnect();
  _aboutScrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in-view'); _aboutScrollObserver.unobserve(e.target); }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
  wrap.querySelectorAll('.scroll-reveal').forEach(el => _aboutScrollObserver.observe(el));
};

// Rules and Regulations is an admin-authored ordered article like About,
// with its own content document so optional images stay out of /settings.
window.openRulesSheet = async function(){
  const s = STATE.settings || {};
  openSheet('Rules and Regulations', `<div id="rulesArticle" class="reveal-in">${articleLoadingHtml()}</div>`);
  const article = $('rulesArticle');
  const finishLoading = startArticleProgress(article);
  const r = await api('/public/rules-content');
  finishLoading();
  await new Promise(resolve => setTimeout(resolve, 100));
  const wrap = $('rulesArticle');
  if (wrap !== article) return;
  const fallback = s.rulesText || ('Minimum recharge ' + fmtUGX(s.minDeposit) + '. Minimum withdraw ' + fmtUGX(s.minWithdraw) + ', a ' + withdrawalFeePct(s) + '% fee applies. Referral commission is paid once, after the first confirmed recharge: Level 1 ' + (s.commL1 ?? 30) + '%, Level 2 ' + (s.commL2 ?? 3) + '%, Level 3 ' + (s.commL3 ?? 2) + '%.');
  const blocks = (r.status === 'success' && Array.isArray(r.blocks) && r.blocks.length) ? r.blocks
    : [{ type: 'text', text: fallback }];
  wrap.innerHTML = blocks.map(b => b.type === 'image'
    ? `<div class="scroll-reveal about-image about-block"><img src="${esc(b.image)}" style="width:100%;height:auto;display:block;border-radius:12px;" alt=""></div>`
    : `<div class="scroll-reveal about-block"><p style="white-space:pre-line;line-height:1.7;color:rgba(255,255,255,.90);">${revealWordsHtml(esc(b.text))}</p></div>`
  ).join('');
  if (_aboutScrollObserver) _aboutScrollObserver.disconnect();
  _aboutScrollObserver = new IntersectionObserver((entries) => {
    entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('in-view'); _aboutScrollObserver.unobserve(e.target); }
    });
  }, { threshold: 0.15, rootMargin: '0px 0px -8% 0px' });
  wrap.querySelectorAll('.scroll-reveal').forEach(el => _aboutScrollObserver.observe(el));
};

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
function tzOffMs(){ const m = REGION && REGION.utcOffsetMin; return (m == null ? 180 : Number(m)) * 60000; }
function eatDayIndex(ts){ return Math.floor((ts + tzOffMs()) / 86400000); }
function eatMidnightAfter(ts){ return (eatDayIndex(ts) + 1) * 86400000 - tzOffMs(); }
// ── SPIN WHEEL (owner: "put the spin, make when I can edit chances and rewards, 10 sections") ──
// The ten amounts come from the server (/turntable/status, set in the admin panel); the chances never leave the server. The wheel draws what
// /turntable/spin answers: the server decides the section, the wheel only turns to it.
var _tt = { slices: [], status: null, busy: false, rot: 0 };
var TT_COLORS = ['#e30613', '#f5a000', '#25262b', '#ffb000', '#c4040f', '#ffcf5c', '#3a3b42', '#ee3b2e', '#d98a00', '#55565d'];
function ttEnabled(){ return !!(STATE.settings && STATE.settings.turntableEnabled); }
function ttNum(n){ return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
function ttWheelSvg(slices){
  const cx = 150, cy = 150, r = 140, n = slices.length || 10, step = 360 / n;
  const pt = (deg, rad) => { const a = (deg - 90) * Math.PI / 180; return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)]; };
  let out = '<svg viewBox="0 0 300 300" width="100%" height="100%" aria-hidden="true">';
  for (let i = 0; i < n; i++) {
    const a0 = i * step, a1 = (i + 1) * step, p0 = pt(a0, r), p1 = pt(a1, r);
    out += '<path d="M' + cx + ' ' + cy + ' L' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2) + ' Z" fill="' + TT_COLORS[i % TT_COLORS.length] + '" stroke="#fff" stroke-width="2"/>';
    const label = ttNum(slices[i]), size = label.length <= 5 ? 16 : label.length <= 6 ? 14 : label.length <= 8 ? 11 : 9;
    out += '<text transform="rotate(' + (a0 + step / 2) + ' ' + cx + ' ' + cy + ')" x="' + cx + '" y="' + (cy - 100) + '" text-anchor="middle" dominant-baseline="middle" font-size="' + size + '" font-weight="800" fill="#fff" style="paint-order:stroke;stroke:rgba(0,0,0,.28);stroke-width:2.4px">' + esc(label) + '</text>';
  }
  return out + '<circle cx="150" cy="150" r="143" fill="none" stroke="#fff" stroke-width="5"/></svg>';
}
function ttSetWheel(slices){
  _tt.slices = slices.slice();
  const box = $('ttWheel'); if (box) box.innerHTML = ttWheelSvg(_tt.slices);
}
function ttPaintStatus(){
  const st = _tt.status || {}, left = Number(st.totalSpins) || 0;
  const n = $('ttSpins'); if (n) n.textContent = left > 0 ? (left === 1 ? '1 spin available' : left + ' spins available') : 'No spins right now';
  const sub = $('ttSub'); if (sub) sub.textContent = left > 0 ? 'Tap SPIN to try your luck.' : 'Every successful recharge gives you 1 spin.';
  const b = $('ttBtn'); if (b) { b.disabled = _tt.busy || left <= 0; b.textContent = _tt.busy ? 'The wheel is turning…' : 'SPIN'; }
}
window.openTurntable = async function(){
  if (!ttEnabled()) return notify('The wheel is not available right now.');
  _tt.busy = false;
  openSheet('Lucky Wheel', `<div class="reveal-in tt-stage">
    <div class="tt-spins" id="ttSpins">Loading…</div>
    <div class="tt-board">
      <div class="tt-pointer" aria-hidden="true"></div>
      <div class="tt-wheel" id="ttWheel"></div>
      <div class="tt-hub" aria-hidden="true"></div>
    </div>
    <div class="tt-result" id="ttResult" aria-live="polite"></div>
    <button class="primary-button tt-go" id="ttBtn" type="button" disabled onclick="ttSpin()">SPIN</button>
    <p class="tt-sub" id="ttSub"></p>
  </div>`);
  const r = await api('/turntable/status');
  if (_openSheetTitle !== 'Lucky Wheel') return;
  if (r.status !== 'success') { $('ttSpins').textContent = r.message || 'Could not load the wheel'; return; }
  if (!r.enabled) { $('ttSpins').textContent = 'The wheel is not available right now.'; return; }
  _tt.status = r; _tt.rot = 0;
  ttSetWheel(Array.isArray(r.slices) && r.slices.length ? r.slices : []);
  ttPaintStatus();
};
window.ttSpin = async function(){
  if (_tt.busy || !rapidTapGuardOk('turntable')) return;
  const st = _tt.status || {};
  if (!(Number(st.totalSpins) > 0)) return notify('No spins left. Every successful recharge gives you 1 spin.');
  _tt.busy = true; ttPaintStatus();
  const res = $('ttResult'); if (res) { res.textContent = ''; res.className = 'tt-result'; }
  const r = await post('/turntable/spin', {});
  if (r.status !== 'success') {
    _tt.busy = false;
    notify(r.message || 'The spin could not be completed. Your balance is unchanged.');
    const fresh = await api('/turntable/status'); if (fresh.status === 'success') { _tt.status = fresh; if ($('ttSpins')) ttPaintStatus(); }
    return;
  }
  // The server says which of its ten amounts it drew: if the wheel on screen was labelled differently, relabel it before it turns.
  if (Array.isArray(r.slices) && r.slices.length && JSON.stringify(r.slices) !== JSON.stringify(_tt.slices)) { const w = $('ttWheel'); if (w) w.style.transition = 'none'; ttSetWheel(r.slices); }
  const n = _tt.slices.length || 10, step = 360 / n, idx = Math.max(0, Math.min(n - 1, Number(r.sliceIndex) || 0));
  const jitter = (Math.random() - .5) * step * .6;                       // stops anywhere inside the section, not always dead centre
  const target = Math.ceil(_tt.rot / 360) * 360 + 360 * 6 + (360 - (idx * step + step / 2 + jitter));
  _tt.rot = target;
  const wheel = $('ttWheel');
  if (wheel) { void wheel.offsetWidth; wheel.style.transition = 'transform 5s cubic-bezier(.12,.7,.12,1)'; wheel.style.transform = 'rotate(' + target + 'deg)'; }
  await new Promise(done => setTimeout(done, wheel ? 5200 : 0));
  _tt.busy = false;
  const won = Number(r.reward) || 0;
  _tt.status = Object.assign({}, _tt.status, { totalSpins: Number(r.totalSpins) || 0, earnedSpins: Number(r.earnedSpins) || 0, dailyAvailable: false });
  if (r.walletBalance != null && STATE.account) STATE.account.walletBalance = r.walletBalance;
  if (won > 0) { try { refreshTransactionsCache(); } catch (_) {} }
  const box = $('ttResult');
  if (box) { box.className = 'tt-result show' + (won > 0 ? ' win' : ''); box.textContent = won > 0 ? 'Congratulations! You won ' + fmtUGX(won) : 'No win this time. Try your luck again!'; }
  if ($('ttSpins')) ttPaintStatus();
  try { patchHomeBalances(); } catch (_) {}
  if (!r.walletBalance && won > 0) { const acc = await api('/account'); if (acc.status === 'success') { STATE.account = acc.account; try { patchHomeBalances(); } catch (_) {} } }
};
function ttHomeCardHtml(){
  return `<div class="checkin-card tt-home">
  <span class="cic-gift">${ICONS.wheel}</span>
  <div class="cic-text">
    <div class="cic-title">Lucky Wheel</div>
    <div class="cic-sub">Every successful recharge gives you 1 spin of the wheel: try to win a reward!</div>
  </div>
  <button class="cic-btn" onclick="openTurntable()">Spin</button>
</div>`;
}
function ttAccountRowHtml(){
  return ttEnabled() ? '<button class="acct-list-card" onclick="openTurntable()"><span class="acct-list-icon">' + ICONS.wheel + '</span><span class="acct-list-label">Lucky Wheel</span>' + ICONS.chevronRight + '</button>' : '';
}
window.openCheckinSheet = function(){
  const a = STATE.account || {};
  const bonus = Number(STATE.settings && STATE.settings.dailyCheckin) || 0;
  const checkinRows = Array.isArray(STATE.transactions)
    ? STATE.transactions.filter(t => String(t.type || '').toLowerCase() === 'checkin')
    : [];
  const totalAmount = checkinRows.length
    ? checkinRows.reduce((sum, t) => sum + Math.max(0, Number(t.amount) || 0), 0)
    : Math.max(0, Number(a.checkinTotal) || 0);
  const now = Date.now();
  const lastAt = a.lastCheckinAt ? Number(a.lastCheckinAt) : 0;
  const onCooldown = !!lastAt && eatDayIndex(lastAt) === eatDayIndex(now);
  const nextAt = onCooldown ? eatMidnightAfter(now) : 0;
  const checkinStyle = STATE.checkinBanner ? ` style="--checkin-bg:url('${esc(STATE.checkinBanner)}')"` : '';
  openSheet('Daily Check-in', `<div class="reveal-in">
    <div class="checkin-panel"${checkinStyle}>
      <div class="checkin-kicker">Total amount earned</div>
      <div class="checkin-total mono">${esc(fmtUGX(totalAmount))}</div>
      <div class="checkin-copy">${onCooldown
        ? `You have checked in today. Your next check-in opens at midnight.`
        : `Check in once each day to earn ${fmtUGX(bonus)}.`}</div>
      <button class="primary-button checkin-action" id="checkinBtn" ${onCooldown ? `data-checkin-next="${nextAt}" disabled` : ''} onclick="submitCheckin()">${onCooldown ? 'Checked in today' : 'Check In &middot; ' + fmtUGX(bonus)}</button>
    </div>
  </div>`);
  if (onCooldown) startCheckinCountdown();
}
// Self-terminating, same idiom as startPlanCountdowns(): the tick just stops
// itself once #checkinBtn's countdown attribute is gone (sheet closed or
// re-rendered), no separate close-hook needed. Once the cooldown genuinely
// reaches zero, flips the button live to its claimable state -- no manual
// refresh/reopen needed to see the app catch up.
var _checkinCountdownTimer = null;
function startCheckinCountdown(){
  if (_checkinCountdownTimer) { clearTimeout(_checkinCountdownTimer); _checkinCountdownTimer = null; }
  if (_openSheetTitle !== 'Daily Check-in') return;
  const btn = document.querySelector('[data-checkin-next]');
  if (!btn) return;
  const remaining = Number(btn.dataset.checkinNext) - Date.now();
  if (remaining <= 0) {
    btn.removeAttribute('data-checkin-next');
    btn.disabled = false;
    const bonus = Number(STATE.settings && STATE.settings.dailyCheckin) || 0;
    btn.innerHTML = 'Check In &middot; ' + fmtUGX(bonus);
    const copy = document.querySelector('.checkin-copy');
    if (copy) copy.textContent = 'Check in once each day to earn ' + fmtUGX(bonus) + '.';
    return;
  }
  _checkinCountdownTimer = setTimeout(() => {
    _checkinCountdownTimer = null;
    startCheckinCountdown();
  }, Math.min(remaining + 150, 2147483000));
}
window.submitCheckin = async function(){
  const btn = $('checkinBtn');
  if (!btn || btn.disabled) return;
  const label = btn.textContent;
  btn.disabled = true; btn.textContent = 'Checking in…';
  const r = await post('/checkin', {});
  if (r.status !== 'success') {
    btn.disabled = false; btn.textContent = label;
    return notify(r.message || 'Could not check in');
  }
  notify(t('Check-in successful ✓'));
  const acc = await api('/account');
  if (acc.status === 'success') STATE.account = acc.account;
  // Same stale-Records fix Round 72 applied to deposit/withdraw --
  // /checkin already wrote a real ledger row server-side by this point;
  // without this, Transaction Statement's Income tab could sit stale for a reload or two
  // (owner: "some records are created or reflect after reloading").
  await refreshTransactionsCache();
  closeSheet({ fromAction: true });
  if (STATE.page === 'home') renderHome();
};

function depWitStatusLabel(desc){
  const parts = String(desc || '').split(': ');
  const label = parts.length >= 2 ? parts[1] : (desc || '');
  return label.replace(/\s*\([^)]*\)\s*$/, '');
}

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

// Manual (admin-number, SMS-matched) deposit collection -- PAY B, and the
// PAY A/PAY B choice screen itself -- was removed outright per owner
// instruction ("remove option for payment methods, remove manual payment
// in the whole codes... remove them all"). Automatic recharge is now the
// only deposit path: one screen, no method choice to make.
window.openDepositSheet = function(){
  const s = STATE.settings || {};
  if (s.depositAvailable === false) return notify('Recharges are not available right now.');
  openDepositFormSheet();
};
var _depChosenAmount = 0;
// USDT (TRC20) -- a third deposit rail alongside the automatic Mobile
// Money flow above (completely untouched by any of this). Only shown when
// the admin has usdtEnabled on, same "nothing changes for anyone until an
// admin turns it on" pattern as every other optional rail in this app.
// Deliberately its OWN simple submit->toast->refresh flow rather than
// routed through the Mobile Money status modal above (openDepositStatusModal
// et al.) -- that modal's copy (USSD fallback codes, "check your phone for
// the prompt") is specific to a push-payment flow a member approves on
// their phone, which a crypto transfer the member already sent before
// ever opening this form simply isn't.
var _depMethod = 'mm';
window.selectDepMethod = function(m){
  _depMethod = m;
  const tabs = $('depMethodRow');
  if (tabs) tabs.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.dm === m));
  $('depMmPanel').style.display = (m === 'mm') ? 'block' : 'none';
  $('depUsdtPanel').style.display = (m === 'usdt') ? 'block' : 'none';
  $('depCardPanel').style.display = (m === 'card') ? 'block' : 'none';
};
function openDepositFormSheet(){
  const s = STATE.settings || {};
  const usdtOn = s.usdtEnabled === true;
  const cardOn = s.cardDepositEnabled === true;
  _depMethod = 'mm';
  // Owner: "when you had selected and gone back you come back when it
  // shows selected but no figure input in amount card." #depAmount/
  // #cardAmount are FRESH inputs every time this sheet opens (no value=
  // carried over from before) -- but _depChosenAmount/_cardChosenAmount
  // are plain module-level vars that never reset, so depositChipsHtml()
  // below kept marking last time's chip .sel against an input that had
  // gone back to empty. Reset both here, the same place _depMethod above
  // already resets on every open, so the chips and the inputs start back
  // in agreement instead of the chip alone remembering a stale pick.
  _depChosenAmount = 0;
  _cardChosenAmount = 0; _usdtIntent = null;
  // Owner: "let the registered number also appear as a default deposit
  // number for mobile money" -- pre-filled, not locked: a deposit can
  // genuinely come from a different mobile-money number than the one the
  // account was registered with (a past round deliberately left this
  // field blank for exactly that reason), so this is a starting point the
  // member can still edit, not a forced value. localDigits() is the same
  // parser phoneToEmail() uses -- it returns null for a stored phone that
  // doesn't match this region's expected shape, so a malformed or
  // legacy-format number never gets shoved into the field as if it were
  // valid.
  const defaultPhone = localDigits((STATE.account || {}).phone) || '';
  // Tab row is built from whichever rails are actually on -- Mobile Money
  // is always first/default and always present; USDT and Card each add
  // their own tab only when the admin has enabled them, so a fresh deploy
  // with neither on shows no tab row at all (byte-for-byte the same single
  // Mobile Money form this sheet always was, same as before either rail
  // existed).
  const manualOn = s.manualPay === true;
  // Owner: "we are using USDT and manual" -- Wave (when the admin has added a Wave payment) and USDT only.
  const methodTabs = [];
  if (manualOn) methodTabs.push(['mm', 'Bank / Wallet']);
  if (usdtOn) methodTabs.push(['usdt', 'USDT (TRC20)']);
  if (!methodTabs.length) methodTabs.push(['mm', 'Bank / Wallet']);
  _depMethod = methodTabs[0][0];
  const tabsHtml = methodTabs.length > 1
    ? `<div class="dep-method-tabs" id="depMethodRow">
      ${methodTabs.map(([k, l]) => `<button type="button" data-dm="${k}" class="${k === _depMethod ? 'on' : ''}" onclick="selectDepMethod('${k}')">${l}</button>`).join('')}
    </div>` : '';
  openSheet('Recharge', `<div class="reveal-in" style="padding-top:18px;">
    ${tabsHtml}
    <div id="depMmPanel" style="${_depMethod === 'mm' ? '' : 'display:none;'}">
    <div class="dep-sec"><span class="bar"></span><span>Select Amount</span></div>
    <div class="dep-amt"><input id="depAmount" type="text" inputmode="numeric" maxlength="9" placeholder="${Number(s.minDeposit) || 0}" oninput="syncDepositQuickAmt()"></div>
    <div class="dep-chips" id="depChips">${depositChipsHtml(s, 'depAmount')}</div>

    ${manualOn ? '' : `<div class="dep-sec" style="margin-top:24px;"><span class="bar"></span><span>Payment Phone</span></div>
    <div class="dep-phone">
      <span class="prefix">${esc(dialPlus())}</span>
      <input id="depPhone" type="tel" inputmode="numeric" placeholder="Your payment number (${esc(phoneHintBody())})" value="${esc(defaultPhone)}" oninput="sanitizePhoneInput(this)">
    </div>
    <div class="dep-hint">Phone number must start with 0 and be ${localLen() + 1} digits</div>`}

    <button class="primary-button" id="depSubmitBtn" style="width:100%;height:54px;padding:0;font-size:17px;margin:22px 0;" onclick="submitDeposit()">Confirm Recharge</button>

    <div class="dep-instr deposit-guide">
      <h3>How to add funds</h3>
      <ol class="deposit-steps">
        ${manualOn ? `<li><b>Choose your amount</b><span>Enter at least ${fmtUGX(s.minDeposit)}.</span></li>
        <li><b>Pay to the account shown</b><span>Tap Confirm Recharge, pick a bank or wallet, copy the account and pay from your own app.</span></li>` : `<li><b>Choose your amount</b><span>Enter at least ${fmtUGX(s.minDeposit)} and the mobile money number to charge.</span></li>
        <li><b>Approve on your phone</b><span>Tap Confirm Recharge, then approve the payment prompt using your mobile money PIN on your phone.</span></li>`}
        <li><b>Follow the payment status</b><span>Wait for confirmation. This checks itself automatically. If money leaves your phone but the balance has not updated, keep the transaction reference and contact Customer Support.</span></li>
      </ol>
    </div>
    </div>

    <div id="depUsdtPanel" style="${_depMethod === 'usdt' ? '' : 'display:none;'}">
      <div class="dep-sec"><span class="bar"></span><span>Amount (USDT)</span></div>
      <div class="dep-amt"><input id="usdtAmt" type="number" step="0.01" inputmode="decimal" placeholder="0" oninput="updateUsdtConversion()"></div>
      <div class="dep-hint">1 USDT = ${fmtUGX(Number(s.usdtRate) || 0)} &middot; you will receive <b id="usdtUgxPreview">${fmtUGX(0)}</b></div>

      <button class="primary-button" id="usdtIntentBtn" style="width:100%;height:54px;padding:0;font-size:17px;margin:22px 0 8px;" onclick="doUsdtIntent()">Get payment amount</button>

      <div id="usdtPayBox" style="display:none;">
        <div class="dep-sec" style="margin-top:24px;"><span class="bar"></span><span>Send exactly this amount</span></div>
        <div class="dep-phone" style="height:auto;padding:12px 0;">
          <span id="usdtExactDisplay" style="font-size:22px;font-weight:800;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;flex:1;"></span>
          <button type="button" class="secondary-button" style="height:34px;padding:0 14px;font-size:12.5px;flex-shrink:0;" onclick="copyUsdtExact()">Copy</button>
        </div>
        <div class="dep-hint">Send every digit, exactly. A different amount cannot be credited automatically. <span id="usdtExpiryHint"></span></div>

        <div class="dep-sec" style="margin-top:24px;"><span class="bar"></span><span>To this address (TRC20 only)</span></div>
        <div class="dep-phone" style="height:auto;padding:12px 0;">
          <span id="usdtAddrDisplay" style="word-break:break-all;font-size:12.5px;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;letter-spacing:.2px;flex:1;">${esc(s.usdtWalletAddress || '')}</span>
          <button type="button" class="secondary-button" style="height:34px;padding:0 14px;font-size:12.5px;flex-shrink:0;" onclick="copyUsdtAddress()">Copy</button>
        </div>
        <div class="dep-hint">TRC20 (Tron) network only &mdash; any other network permanently loses the funds.</div>

        <div class="dep-sec" style="margin-top:24px;"><span class="bar"></span><span>Transaction Hash (TXID)</span></div>
        <div class="dep-phone">
          <input id="usdtTxid" type="text" placeholder="Paste your transaction hash" style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
        </div>

        <button class="primary-button" id="usdtGoBtn" style="width:100%;height:54px;padding:0;font-size:17px;margin:22px 0;" onclick="doUsdtDeposit()">Submit USDT Payment</button>
      </div>

      <div class="dep-instr deposit-guide">
        <h3>How USDT recharges work</h3>
        <ol class="deposit-steps">
          <li><b>Get your payment amount</b><span>Minimum ${fmtUGX(s.minDeposit)}${Number(s.usdtRate) > 0 ? ` (about ${(Number(s.minDeposit) / Number(s.usdtRate)).toFixed(2)} USDT)` : ''}. Enter it and tap Get payment amount. You are given an exact amount with extra digits that belong only to you.</span></li>
          <li><b>Send exactly that amount</b><span>On the TRC20 (Tron) network only, to the address shown. Then copy the TXID from your wallet app, paste it here and tap Submit.</span></li>
          <li><b>Wait for verification</b><span>Most payments confirm within a minute, automatically. If yours is still pending, reopen Transaction Statement later to check.</span></li>
        </ol>
      </div>
    </div>

    <div id="depCardPanel" style="display:none;">
      <div class="dep-sec"><span class="bar"></span><span>Select Amount</span></div>
      <div class="dep-amt"><input id="cardAmount" type="text" inputmode="numeric" maxlength="9" placeholder="${Number(s.minDeposit) || 0}" oninput="syncCardQuickAmt()"></div>
      <div class="dep-chips" id="cardChips">${depositChipsHtml(s, 'cardAmount')}</div>

      <button class="primary-button" id="cardGoBtn" style="width:100%;height:54px;padding:0;font-size:17px;margin:22px 0;" onclick="doCardDeposit()">Pay with Card</button>

      <div class="dep-instr deposit-guide">
        <h3>How card payments work</h3>
        <ol class="deposit-steps">
          <li><b>Enter your amount</b><span>At least ${fmtUGX(s.minDeposit)}.</span></li>
          <li><b>Pay on the secure card page</b><span>Tap Pay with Card and enter your card details on MarzPay's own payment page.</span></li>
          <li><b>Return to the app</b><span>Your balance updates automatically once the payment is confirmed.</span></li>
        </ol>
      </div>
    </div>
  </div>`);
}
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
        fireConfetti();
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
    .slice(0, 8);
  const chosen = _chosenAmountFor(inputId);
  return amounts.map(a =>
    `<button type="button" class="dep-chip${a === chosen ? ' sel' : ''}" data-amt="${a}" onclick="pickDepositAmount(${a},'${inputId}')">${Number(a).toLocaleString('en-US')}</button>`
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
};
window.closeDepositStatusModal = function(){
  // Cancels the success screen's own auto-redirect countdown if the member
  // taps Close/Back before it fires on its own -- otherwise the timer would
  // still be alive and try to close (or navigate) a modal that is already
  // closed, moments later.
  if (_depSuccessRedirectTimer) { clearInterval(_depSuccessRedirectTimer); _depSuccessRedirectTimer = null; }
  $('depStatusBg').classList.remove('show');
  document.body.classList.remove('deposit-status-open');
  unlockBodyScroll();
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
  if (c) c.style.display = showClose ? 'block' : 'none';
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
  $('depStatusIcon').className = 'dep-status-icon';
  // Dedicated Choco rings replace the payment provider's old loader artwork.
  $('depStatusIcon').innerHTML = DEPOSIT_POLL_SPIN;
  $('depStatusTitle').textContent = 'Processing your recharge';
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
    + '<li>Approve the payment to complete your recharge.</li>'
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
var _depSuccessRedirectTimer = null;
function setDepositStatusSuccess(){
  fireConfetti();
  $('depStatusIcon').className = 'dep-status-icon success';
  // The owner's own artwork, cut out of the images he supplied.
  $('depStatusIcon').innerHTML = '<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="var(--snow-green-soft)" stroke="var(--snow-green)" stroke-width="4"/><path d="M36 61l15 15 34-36" stroke="var(--snow-green)" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // Owner: "let me think that on payment success it says congratulations
  // payment has been received {added to your wallet} redirecting back home
  // in 5 seconds or you can say so back the button should be available."
  $('depStatusTitle').textContent = 'Congratulations! 🎉';
  // Names the actual figure when it is known (it always is on the automatic
  // path, since the pending state set it moments earlier) and falls back to
  // wording that reads properly without one -- the manual-deposit path lands
  // here from handleManualDepositStatusResult() without ever showing pending.
  // brandName(), not the literal: the app's name is admin-settable.
  const amountLine = _depPendingAmount
    ? 'Payment received — ' + esc(fmtUGX(_depPendingAmount)) + ' has been added to your wallet.'
    : 'Payment received — your recharge has been added to your ' + esc(brandName()) + ' wallet.';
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
      closeDepositStatusModal();
      return;
    }
    secondsLeft--;
  };
  if (_depSuccessRedirectTimer) clearInterval(_depSuccessRedirectTimer);
  tick();
  _depSuccessRedirectTimer = setInterval(tick, 1000);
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
  $('depStatusIcon').innerHTML = '<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="50" fill="var(--snow-wine-soft)" stroke="var(--snow-wine)" stroke-width="4"/><line x1="60" y1="34" x2="60" y2="70" stroke="var(--snow-wine)" stroke-width="9" stroke-linecap="round"/><circle cx="60" cy="86" r="5.5" fill="var(--snow-wine)"/></svg>';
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
    || 'This recharge did not go through. This can happen if you did not approve the prompt in time, cancelled it, or had insufficient funds. Your ' + brandName() + ' balance has not changed.') + '</p>';
  // Undoes setDepositStatusSuccess()'s own "Back to Home" relabel -- this
  // button means plain Close here, on a modal a later deposit attempt can
  // reuse without a fresh page load in between.
  const cf = $('depStatusCloseBtn'); if (cf) cf.textContent = 'Close';
  setDepButtons(false, true);
}
function setDepositStatusUnknown(){
  $('depStatusIcon').className = 'dep-status-icon';
  $('depStatusIcon').innerHTML = DEPOSIT_POLL_SPIN;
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
window.submitDeposit = async function(){
  const submitBtn = $('depSubmitBtn');
  if (!submitBtn || submitBtn.disabled || !$('depAmount')) return;
  const amount = parseMoneyInput($('depAmount').value);
  if ((STATE.settings || {}).manualPay === true) {
    if (!amount || amount <= 0) return notify('Enter a valid amount');
    if (amount < (Number((STATE.settings || {}).minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX((STATE.settings || {}).minDeposit));
    return openManualPayFlow(amount);
  }
  if (!$('depPhone')) return;
  // Owner: "why when one didn't put number, it just continues to poll ... l
  // tried to leave not putting number and clicked confirm deposit but it
  // didn't reject it just continued to go to poll page."
  //
  // The amount was validated here and the phone simply was not, so an empty
  // field went to the server, which fell back to the account's own registered
  // number, created a real deposit and answered success -- so the app went
  // happily on to the poll page for a payment prompt the member never asked
  // for. It also produced the broken "+256" with no digits on that screen,
  // because the display fell back to a bare country code.
  //
  // cleanPhone() is the SAME rule the server applies, so what is accepted
  // here and what is accepted there cannot drift apart.
  const phone = cleanPhone($('depPhone').value);
  if (!amount || amount <= 0) return notify('Enter a valid amount');
  // Card (doCardDeposit()) and USDT (doUsdtDeposit()) both already check
  // this client-side before ever hitting the network; Mobile Money was the
  // one rail still relying entirely on the server's own rejection, which
  // meant a below-minimum amount round-tripped to the server and back
  // before the member found out, instead of failing instantly like the
  // other two.
  const s = STATE.settings || {};
  if (amount < (Number(s.minDeposit) || 0)) return notify('Minimum amount is ' + fmtUGX(s.minDeposit));
  if (!phone) return notify('Enter the mobile money number to charge.');
  submitBtn.disabled = true; submitBtn.textContent = 'Sending request…';
  let r;
  try {
    // No network field on this form (Round 145) -- the gateway detects it
    // from the phone number itself; server.js already treats `network` as
    // optional here.
    r = await post('/deposit/marzpay', { amount, phone });
  } finally {
    // Restores the button's resting label after a failed attempt -- must
    // match whatever submitBtn actually reads at rest (see the sheet's own
    // button above), or a member whose recharge failed is left looking at a
    // button that silently renamed itself.
    submitBtn.disabled = false; submitBtn.textContent = 'Confirm Recharge';
  }
  if (r && r.stale) return;
  if (!r || r.status !== 'success') return notify((r && r.message) || 'Could not start recharge');
  // Same stale-Records fix as submitWithdraw() -- /deposit/marzpay already
  // wrote a "Processing" ledger row server-side by this point, refresh the
  // cache now so it's actually there the next time Records opens.
  refreshTransactionsCache().catch(() => {});
  if ($('depSubmitBtn') === submitBtn && _openSheetTitle === 'Recharge') closeSheet({ fromAction: true });
  openDepositStatusModal(amount, phone);
  pollDepositStatus(r.depositId);
};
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
var WV_IMG_ICON = 'data:image/png;base64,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';
var WV_IMG_PAYWITH = 'data:image/png;base64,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';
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
  try { if (_openSheetTitle === 'Recharge') closeSheet({ fromAction: true }); } catch (_) {}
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
var _witSelectedWalletId = null;
function witSelectedWallet(){
  const accounts = STATE.bankAccounts || [];
  if (_witSelectedWalletId) {
    const hit = accounts.find(a => a.id === _witSelectedWalletId);
    if (hit) return hit;
  }
  return accounts[0] || null;
}
window.openWithdrawSheet = async function(){
  const s = STATE.settings || {};
  _witSelectedWalletId = null;
  openSheet('Withdraw', '');
  // Paint the actual withdrawal page immediately. Waiting for /bank/list
  // left a transparent-looking empty sheet over Home on a cold open.
  paintWithdrawSheet(s);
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
    const submitBtn = $('witSubmitBtn');
    if (submitBtn) submitBtn.disabled = _withdrawSubmitting;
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
function withdrawHoursLine(s){
  const w = withdrawWindow(s);
  if (!w.enabled) return 'Withdraw can be requested at any time of day.';
  return `Withdraw time: ${esc(w.from)} to ${esc(w.to)}.`;
}
// The wallet card, plus a "Switch wallet" picker when more than one saved
// wallet exists (owner: "make when one can add multiple banks") -- a
// separate small toggle list under the card, reusing the exact
// .prov-list/.prov-opt look the provider picker already established,
// rather than sending the member all the way to the Wallet sheet just to
// choose which of their OWN already-saved wallets this one withdrawal goes
// to. Isolated in its own function so openWithdrawSheet()'s post-fetch
// update can repaint only this block, never #witAmount.
function witWalletBlockHtml(s){
  const accounts = STATE.bankAccounts || [];
  const w = witSelectedWallet();
  const switcher = accounts.length > 1 ? `
    <div class="prov-pick" id="witWalletPick">
      <button class="btn-bind" type="button" style="margin:0 0 10px;" onclick="toggleWitWalletPicker()">Switch wallet</button>
      <div class="prov-list" id="witWalletList">
        ${accounts.map(a => `<button type="button" class="prov-opt${w && a.id === w.id ? ' on' : ''}" onclick="selectWitWallet('${esc(a.id)}')">${esc(walletDestDisplay(a))} — ${esc(String(a.network || '').replace(/\s*(Mobile )?Money$/i, ''))}</button>`).join('')}
      </div>
    </div>` : '';
  return `<div id="witWallet">${walletCardHtml(w)}</div>
    ${switcher}
    <button id="witBindBtn" class="btn-bind" type="button" onclick="openWalletSheet()">${accounts.length ? 'Manage Wallets' : 'Bind Wallet'}</button>`;
}
window.toggleWitWalletPicker = function(){
  const box = $('witWalletPick');
  if (box) box.classList.toggle('open');
};
window.selectWitWallet = function(id){
  _witSelectedWalletId = id;
  const s = STATE.settings || {};
  const block = $('witWalletBlock');
  if (block) block.innerHTML = witWalletBlockHtml(s);
};
// Closes the wallet switcher the same way the provider picker's own
// document-level listener does -- tapping anywhere outside it.
document.addEventListener('click', function(e){
  const box = document.getElementById('witWalletPick');
  if (box && box.classList.contains('open') && !box.contains(e.target)) box.classList.remove('open');
});
// Withdraw.dc.html. Replaces the form inherited from Snow: a tinted balance
// card, a UGX-prefixed amount field, the bound wallet shown as the same
// bank-card tile the Wallet screen uses (not a <select> of several), the
// trade-password field, the fee line, and the instruction card.
function paintWithdrawSheet(s){
  const balance = (STATE.account && STATE.account.walletBalance) || 0;
  const w = witSelectedWallet();
  const fee = withdrawalFeePct(s);
  $('sheetBody').innerHTML = `<div class="reveal-in" style="padding-top:18px;">
    <div id="witWalletBlock">${witWalletBlockHtml(s)}</div>

    <div class="wit-bal">
      <div class="lbl">Available Balance</div>
      <div class="val">${fmtUGX(balance)}</div>
    </div>
    <div class="wit-amt">
      <span>${esc(cur())}</span>
      <input id="witAmount" type="text" inputmode="numeric" maxlength="9" placeholder="${Number(s.minWithdraw) || 0}" oninput="syncWithdrawReceiveAmt()">
    </div>

    <div class="wit-fee">Fee: ${fee}%</div>
    <div class="form-hint" id="witReceiveHint" style="margin:0 0 8px;display:none;">You'll receive: <strong id="witReceiveAmt">${fmtUGX(0)}</strong></div>

    <button class="primary-button" id="witSubmitBtn" style="width:100%;height:54px;padding:0;font-size:17px;margin:14px 0 22px;" ${_withdrawSubmitting ? 'disabled' : ''} onclick="submitWithdraw()">Confirm Withdraw</button>

    <div class="wit-instr withdrawal-guide">
      <h3>Before you withdraw</h3>
      <dl>
        <div><dt>Receiving account</dt><dd>Check the name and ${w && !isMobileMoneyNetwork(w.network) ? 'bank account number' : 'mobile money number'} above. Your payout goes to this linked wallet.</dd></div>
        <div><dt>Amount to request</dt><dd>Minimum ${fmtUGX(s.minWithdraw)}${Number(s.maxWithdraw) > 0 ? `; maximum ${fmtUGX(s.maxWithdraw)}` : ''}. Review the fee and the amount you will receive before confirming.${Number(s.withdrawMultiple) > 0 ? ` Use a multiple of ${fmtUGX(s.withdrawMultiple)}.` : ''}</dd></div>
        <div><dt>Availability</dt><dd>${withdrawHoursLine(s)}${Number(s.maxWithdrawalsPerDay) > 0 ? ` Up to ${Number(s.maxWithdrawalsPerDay)} requests per day.` : ''}</dd></div>
        <div><dt>After submitting</dt><dd>Follow the payout in Transaction Statement → Withdrawals. Wait for a pending request to finish before submitting another.</dd></div>
      </dl>
    </div>
  </div>`;
}
function withdrawalFeePct(s){
  const value = Number(s && s.withdrawFeePct);
  return s && s.withdrawFeePct != null && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 15;
}
window.syncWithdrawReceiveAmt = function(){
  const el = $('witReceiveAmt');
  if (!el) return;
  const s = STATE.settings || {};
  const amount = parseMoneyInput($('witAmount').value);
  const fee = Math.round(amount * withdrawalFeePct(s) / 100);
  const net = Math.max(0, amount - fee);
  el.textContent = fmtUGX(net);
  // Hidden until there is an amount, so the resting screen shows just
  // "Fee: 15%" like the mockup, and the net figure appears exactly when it
  // becomes meaningful.
  const hint = $('witReceiveHint');
  if (hint) hint.style.display = amount > 0 ? '' : 'none';
};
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
  // several now that Choco allows saving more than one (see
  // witSelectedWallet()'s own comment).
  const acct = witSelectedWallet();
  if (!amount || amount <= 0) return notify('Enter a valid amount.');
  // Mirrors the server's rule so the member is told BEFORE a round trip.
  // The server checks it again -- this is a courtesy, not the enforcement.
  const wMult = Math.max(0, Math.floor(Number((STATE.settings || {}).withdrawMultiple) || 0));
  if (wMult > 0 && amount % wMult !== 0) {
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
  if (win.enabled && !win.open)
    return notify(`Withdraw is open from ${win.from} to ${win.to}. Please come back then.`);
  _withdrawSubmitting = true;
  submitBtn.disabled = true; submitBtn.textContent = 'Submitting…';
  let r;
  try { r = await post('/withdraw/request', { amount, network: acct.network, phone: acct.phone }); }
  finally {
    _withdrawSubmitting = false;
    submitBtn.disabled = false; submitBtn.textContent = 'Confirm Withdraw';
    // A background /bank/list landing mid-request can have repainted the
    // wallet block (see openWithdrawSheet()) and left a DIFFERENT button
    // element in the DOM -- disabled state is only ever about an in-flight
    // request now, not wallet presence, so the new one is simply enabled.
    const current = $('witSubmitBtn');
    if (current && current !== submitBtn) current.disabled = false;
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
  notify(`Withdraw of ${fmtUGXCents(amount)} is processing. You will receive `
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
    if (STATE.page === 'account') renderAccount();
  } catch (_) { /* the figure on screen is already the post-debit one */ }
}

// Owner: "investment confirmation dialog should be removed completely."
// Buy Now now purchases straight away. The card the button sits on is the
// only place the price and payout are shown before the money moves, which is
// why productCardHtml() must keep showing both.
// The button is disabled while the request is in flight -- with no dialog in
// the way, a double tap would otherwise fire two purchases, and /invest/create
// has no client-side retry guard of its own.
window.openInvestConfirm = function(tierKey, btn){
  const p = (STATE.products||[]).find(x => x.key === tierKey);
  if (!p || (btn && btn.disabled)) return;
  const fig = planFigures(p);
  $('confirmSheet').innerHTML = `
    <h3>Confirm Investment</h3>
    <p class="confirm-sub">Review this asset before investing.</p>
    <div class="confirm-row"><span>Asset</span><b class="mono">${esc(p.name || 'Asset')}</b></div>
    <div class="confirm-row"><span>Cost</span><b class="mono">${fmtUGX(Number(p.price) || 0)}</b></div>
    <div class="confirm-row"><span>Term</span><b>${fig.cycle} Days</b></div>
    <div class="confirm-row"><span>Daily Yield</span><b class="mono">${fmtUGX(fig.daily)}</b></div>
    <div class="confirm-row"><span>Expected Return</span><b class="mono">${fmtUGX(fig.expected)}</b></div>
    <button class="primary-button" id="confirmActionBtn" style="width:100%;padding:15px 0;font-size:15px;margin-top:16px;">Buy Asset</button>
    <button class="secondary-button" style="width:100%;padding:13px 0;font-size:14px;margin-top:10px;border:none;" onclick="closeConfirm()">Cancel</button>`;
  const actionBtn = $('confirmActionBtn');
  actionBtn.onclick = async () => {
    if (actionBtn.disabled) return;
    actionBtn.disabled = true; actionBtn.textContent = 'Buying…';
    const result = await api('/invest/create', { method:'POST', body:JSON.stringify({ tierKey }) });
    if (result.status !== 'success') {
      actionBtn.disabled = false; actionBtn.textContent = 'Buy Asset';
      const short = result.code === 'INSUFFICIENT_BALANCE' || /^Need .*, have /.test(String(result.message || ''));
      if (short) {
        closeConfirm();
        notify('Insufficient balance, redirecting to recharge…', () => openDepositSheet());
        setTimeout(() => { if (_notifyOnClose) closeNotify(); }, 1800);
        return;
      }
      notify(result.message || 'Could not complete investment');
      return;
    }
    closeConfirm();
    showPage('home');
    notify(`${p.name} is now running. See it in My Assets below Daily Check-in.`);
  };
  $('confirmBg').classList.add('show');
  lockBodyScroll();
};
// Plain yes/no confirm, no PIN -- used where an action doesn't move money
// (e.g. removing a saved withdrawal account, see deleteWithdrawalAccount()).
// The actual money-moving confirm flows (Invest, Withdraw) have their own
// dedicated PIN-carrying dialogs and don't go through this.
function openSimpleConfirm(title, body, onConfirm){
  $('confirmSheet').innerHTML = `
    <h3>${esc(title)}</h3>
    <p class="confirm-sub" style="margin:0 0 14px;">${esc(body)}</p>
    <button class="primary-button" id="confirmActionBtn" style="width:100%;padding:15px 0;font-size:15px;">Confirm</button>
    <button class="secondary-button" style="width:100%;padding:13px 0;font-size:14px;margin-top:10px;border:none;" onclick="closeConfirm()">Cancel</button>`;
  const actionBtn = $('confirmActionBtn');
  actionBtn.onclick = async () => {
    if (actionBtn.disabled) return;
    actionBtn.disabled = true; actionBtn.textContent = 'Working…';
    try {
      const ok = await onConfirm();
      if (ok) { closeConfirm(); return; }
    } catch (_) {
      notify('Could not complete that action. Please try again.');
    } finally {
      // A successful action closes the dialog. Only restore this exact button
      // if this same dialog is still open (a new dialog may already exist).
      if ($('confirmBg').classList.contains('show') && $('confirmActionBtn') === actionBtn) {
        actionBtn.disabled = false;
        actionBtn.textContent = 'Confirm';
      }
    }
  };
  $('confirmBg').classList.add('show');
  lockBodyScroll();
}

// The Cancel button and backdrop both call this by name from inline markup.
// It must be a window property; a missing global here leaves confirmBg up and
// keeps the document's scroll lock active, which traps the member on screen.
window.closeConfirm = function(){
  $('confirmBg').classList.remove('show');
  $('confirmSheet').innerHTML = '';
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
  window._installPrompt.prompt();
  await window._installPrompt.userChoice.catch(() => {});
  window._installPrompt = null;
};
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

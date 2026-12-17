'use strict';
// The admin panel can be switched to French (EN | FR): the table ships with it, the page has the switch, the offline cache keeps the table, and the Snack-only sentences are translated.
const fs = require('fs'), path = require('path'); const R = f => fs.readFileSync(path.join(__dirname, f), 'utf8');
let fails = 0, checks = 0; const ok = (c, m, x) => { checks++; if (!c) { fails++; console.log('FAIL', m, x || ''); } };
const src = JSON.parse(R('admin-src/lang-fr.json')), built = R('admin/lang-fr.json');
ok(built === R('admin-src/lang-fr.json'), 'admin/lang-fr.json is the built copy of admin-src/lang-fr.json (run node build-admin.js)');
ok(Object.keys(src.dict).length >= 1000 && src.pats.length >= 100, 'the French table has 1000+ sentences and 100+ patterns', [Object.keys(src.dict).length, src.pats.length]);
for (const [k, v] of Object.entries({ 'Approve': 'Approuver', 'Paid by hand': 'Payé à la main', 'Check status': "Vérifier l'état", 'Treasure Keys': 'Clés au trésor', 'Callbacks': 'Notifications reçues', 'Welcome popup': "Fenêtre d'accueil", 'Test that BankPay can reach us': 'Tester que BankPay peut nous joindre', 'BankPay balance': 'Solde BankPay', 'Pending': 'En attente', 'Processing': 'En traitement' })) ok(src.dict[k] === v, 'French for "' + k + '"', src.dict[k]);
const html = R('admin-src/index.html');
ok((html.match(/class="adm-lang"/g) || []).length === 2 && /setAdminLang\('fr'\)/.test(html), 'the EN | FR switch is on the login card and in the top bar');
ok(/if \(localStorage\.getItem\(ADM_LANG_KEY\) === 'fr'\) LANG = 'fr'/.test(html) && /var LANG = 'en';/.test(html), 'English by default, French when chosen (kept per browser)');
ok(/lang-fr\.json/.test(R('admin/sw.js')), 'the offline cache keeps the French table');
// every pattern in the table is a valid regular expression, and the dynamic Snack sentences translate
const re = src.pats.map(p => { try { return [new RegExp('^' + p[0] + '$'), p[1]]; } catch (e) { return null; } });
ok(re.every(Boolean), 'every pattern is a valid regular expression', src.pats.filter((p, i) => !re[i]).map(p => p[0]).slice(0, 2));
const hit = s => re.filter(Boolean).some(([r]) => r.test(s)) || s in src.dict;
for (const s of ['Right now it is Monday 04:31 Cameroon time. The hours switch is off: members can withdraw at any hour.', 'Right now it is Friday 12:05 Cameroon time: withdrawing is OPEN.', 'Checked 4 BankPay recharge(s): 1 credited, 2 closed by BankPay, 1 still unpaid.', 'The BankPay balance is XAF 500, less than the FCFA 1,000 to send. Top up BankPay first.', '14 Dec, 04:34', 'BankPay did not accept it: refused']) ok(hit(s), 'a pattern translates: ' + s.slice(0, 60));
for (const s of ['Multi-account guard', 'No referral rewards for multi-accounts', 'Scan now', 'Nobody is blocked.', 'Allow rewards', 'Block again', 'Same IP address as another account', 'Tried a withdrawal number saved by another account', 'Same deposit number as another account', '2 blocked. Phones on mobile data can share one address, so check a member before you leave them blocked. Allowing a member only affects rewards from now on.', '2 blocked, 1 allowed by you. Phones on mobile data can share one address, so check a member before you leave them blocked. Allowing a member only affects rewards from now on.', 'Done: 3 newly blocked.']) ok(hit(s), 'French for the multi-account guard: ' + s.slice(0, 50));
console.log(fails ? fails + ' FAILED of ' + checks : 'snack-admin-french OK (' + checks + ' checks)'); process.exit(fails ? 1 : 0);

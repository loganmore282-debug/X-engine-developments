'use strict';
// LANGUAGE (server side): every sentence the new features module can send has a French row, no French row is left in English, placeholders survive the
// translation, and a live pass shows French messages in Cote d'Ivoire and English in Uganda for the new endpoints (two-way: no English leaks into French
// answers, no French into English ones).
const fs = require('fs');
const { harness } = require('./test-choco-lib'), h = harness('language');
const extra = require('./i18n-extra').exact, i18n = require('./i18n-server');
const src = fs.readFileSync(__dirname + '/features.js', 'utf8');
const lit = "'((?:[^'\\\\\\n]|\\\\.)*)'", unq = s => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
const used = new Set();
for (const m of src.matchAll(new RegExp("\\bT\\(\\s*" + lit, 'g'))) used.add(unq(m[1]));
// sentences passed through notify(): title + body are translated at read time with T(...)
for (const m of src.matchAll(new RegExp("notify\\([^;]*?'(?:money|announcement|points|info)'\\s*,\\s*" + lit + "\\s*,\\s*" + lit, 'g'))) { used.add(unq(m[1])); used.add(unq(m[2])); }
for (const m of src.matchAll(new RegExp("PTS_LABELS\\s*=\\s*\\{([^}]*)\\}", "g"))) for (const x of m[1].matchAll(new RegExp(":\\s*" + lit, 'g'))) used.add(unq(x[1]));
for (const w of ['Weekly salary', 'Monthly salary', 'Annual salary', 'Lucky draw prize', 'Invite bonus', 'Purchase cashback', 'Salary received', 'Reward redeemed']) used.add(w);
const FR = /[àâçéèêëîïôùûœ]|\b(vous|votre|pour|les|des|pas|avez|jeton|points|code|salaire|tirage|introuvable|invalide|réessayer|nom|mois)\b/i;
(async () => { try {
  // static
  let missing = [], untranslated = [], badHolders = [];
  for (const s of used) {
    const fr = i18n.toFrench(s);
    if (!extra[s] && fr === s && !/^[\d{}\s.,:]*$/.test(s)) missing.push(s);
    const cell = extra[s]; if (!cell) continue;
    h.ok(cell !== s || /^(Bronze|Points|\{0\} points)$/.test(s), 'a French row must not equal its English: ' + s);
    const a = (s.match(/\{\d+\}/g) || []).sort().join(), b = (cell.match(/\{\d+\}/g) || []).sort().join(); if (a !== b) badHolders.push(s);
  }
  h.ok(used.size > 60, 'found the sentences in features.js', used.size);
  h.eq(missing, [], 'every sentence of features.js has a French row'); h.eq(badHolders, [], 'placeholders {0} {1} are kept in every row');
  // the sentences added in server.js
  for (const s of ['This product is sold out.', 'This product is coming soon.', 'Lucky Draw', 'Salary', 'Points Exchange', 'Points Reward', 'Purchase Cashback', 'Invite Bonus']) h.ok(extra[s] || i18n.toFrench(s) !== s, 'server.js text has a French row: ' + s);
  h.ok(/^Vous avez gagné 12 points/.test(i18n.toFrench('You won 12 points!')), 'a template with a number is translated', i18n.toFrench('You won 12 points!'));
  h.eq(i18n.toFrench('Salary of UGX 5,000 added to your balance.').startsWith('Salaire de'), true, 'a template with a money text is translated');

  // live
  await h.start();
  const ug = await h.signup(h.UG(1), { fund: 500000 }), ci = await h.signup(h.CI(1), { fund: 500000 });
  const probes = [
    ['POST', '/points/exchange', { points: 1 }], ['POST', '/points/redeem', { itemId: 'zz' }], ['POST', '/wheel/activate', { code: 'NOPE-NOPE' }], ['POST', '/wheel/spin', { requestId: 'abcdefgh1234' }],
    ['POST', '/salary/claim', { period: 'weekly' }], ['POST', '/salary/claim', { period: 'x' }], ['GET', '/orders/detail?id=zz'], ['GET', '/notifications/detail?id=n:zz'], ['POST', '/account/withdrawal-pin', { pin: '1' }],
    ['POST', '/account/profile', { name: 'x' }], ['GET', '/checkin/status?month=bad'], ['POST', '/invest/create', { tierKey: 'zzz' }] ];
  const seen = { ug: [], ci: [] };
  for (const [m, p, b] of probes) {
    const a = await h.call(m, p, b || null, h.tok(ug)), c = await h.call(m, p, b || null, h.tok(ci));
    if (a.j && a.j.message) seen.ug.push([p, a.j.message]); if (c.j && c.j.message) seen.ci.push([p, c.j.message]);
  }
  h.ok(seen.ci.length >= 8 && seen.ug.length >= 8, 'the probes produced messages', [seen.ci.length, seen.ug.length]);
  for (const [p, msg] of seen.ci) { const en = (seen.ug.find(x => x[0] === p) || [])[1]; h.ok(msg !== en && (FR.test(msg) || /^[A-ZÉ][a-zé]+ (inconnu|introuvable)/.test(msg)), 'French in Cote d Ivoire: ' + p + ' -> ' + msg + ' (English: ' + en + ')'); }
  for (const [p, msg] of seen.ug) h.ok(!/[àâçéèêëîïôùûœ]/.test(msg) && !/\b(vous|votre|pas|avez|jeton)\b/i.test(msg), 'English in Uganda: ' + p + ' -> ' + msg);
  // the public texts that live in config: guide, level names, tiles are English / French by country
  const gu = (await h.get(ug, '/wheel/status')).j.guide, gc = (await h.get(ci, '/wheel/status')).j.guide; h.ok(/token/.test(gu) && !/jeton/.test(gu) && /jeton/.test(gc), 'prize guide per language');
  const vu = (await h.get(ug, '/vip/status')).j.levels.map(l => l.name), vc = (await h.get(ci, '/vip/status')).j.levels.map(l => l.name); h.eq(vu, ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond'], 'English level names'); h.eq(vc, ['Bronze', 'Argent', 'Or', 'Platine', 'Diamant'], 'French level names');
  // money text of the member's own currency
  await h.admin('POST', '/admin/features/config', { section: 'salary', value: { weekly: { enabled: true, amount: 2500, opensOn: 1 } } }, 'ci');
  const sc = await h.post(ci, '/salary/claim', { period: 'weekly' }); h.ok(sc.s === 200 && /2[\s\u202f\u00a0,.]?500/.test(sc.j.message) && /FCFA/.test(sc.j.message) && !/UGX/.test(sc.j.message), 'amount in FCFA, in French', sc.j.message);
  await h.finish('language (server)');
} catch (e) { await h.fail(e); } })();

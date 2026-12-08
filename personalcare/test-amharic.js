'use strict';
// Amharic is offered next to English: the table is sound (every placeholder kept, real Ethiopic text), the member app switches to it (labels, a sentence template, a server
// message, the document language) and back, and the picker lists አማርኛ. The shipped app starts in English.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
const src = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), html = fs.readFileSync(__dirname + '/user-src/index.html', 'utf8');
const grab = name => { const a = src.indexOf('var ' + name + ' = ['), b = src.indexOf('\n];', a); return vm.runInNewContext('(' + src.slice(a + ('var ' + name + ' = ').length, b + 2) + ')'); };
const AM = grab('LANG_AM'), AMP = grab('LANG_AM_P'), ROWS = grab('LANG_ROWS'), PATS = grab('LANG_PATTERNS');
const ETH = /[ሀ-፿]/, ph = s => (String(s).match(/\{\d\}/g) || []).sort().join('');
// a label and its value in ONE text node never matches a table row (the Team member card stayed English): every label sits in its own element
for (const lab of ['Mobile：', 'Deposit：', 'Withdraw：', 'Time :']) ok(src.includes('<i class="ck-lb">' + lab + '</i>'), 'the Team member card keeps "' + lab + '" in its own element so it can be translated');
ok(!/<b>Mobile： \$\{|>Deposit： \$\{|>Withdraw： \$\{|>Time : \$\{/.test(src), 'and no label is glued to its value any more');
ok(AM.some(r => r[0] === 'Purchased'), 'the Purchased tag has an Amharic row');
ok(AM.length > 600 && AMP.length > 60, 'the Amharic table is filled: ' + AM.length + ' rows, ' + AMP.length + ' templates');
const seen = new Set(); for (const [en, am] of AM) { ok(!seen.has(en), 'one Amharic row per English text: ' + en); seen.add(en); ok(typeof am === 'string' && am.length > 0 && am !== en, 'translated: ' + en); }
for (const [en, am] of AM) if (!/^[A-Z0-9 \-+().,:]+$/.test(am)) ok(ETH.test(am), 'written in Ethiopic script: ' + en);
for (const [en, am] of AMP) { ok(ph(en) === ph(am), 'placeholders kept: ' + en); ok(ETH.test(am), 'written in Ethiopic script: ' + en); }
const rowEn = new Set(ROWS.map(r => r[0])); const covered = ROWS.filter(r => AM.some(a => a[0] === r[0])).length;
ok(covered / ROWS.length > 0.85, 'Amharic covers nearly every row: ' + covered + ' of ' + ROWS.length);
for (const k of ['Home', 'Deposit', 'Withdraw', 'Daily profit', 'Total return', 'Price', 'Days', 'Running', 'Settlement countdown', 'Complete your payment', 'Pay now', 'Refresh']) ok(seen.has(k), 'Amharic has: ' + k);
ok(/native: '\\u12A0\\u121B\\u122D\\u129B'/.test(src) && /languages: \['en', 'fr', 'am'\], defaultLang: 'en'/.test(src), 'the picker offers Amharic and the app starts in English');
ok(/html\[lang="am"\] body/.test(html), 'an Ethiopic font is set for Amharic');
// the running app
const dom = new JSDOM(html, { url: 'http://161.97.98.107:8104/', runScripts: 'outside-only', pretendToBeVisual: true }), w = dom.window, d = w.document;
w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {}; w.matchMedia = () => ({ matches: true, addListener() {}, removeListener() {} });
w.fetch = async () => ({ ok: true, status: 200, json: async () => ({ status: 'success', settings: {}, products: [], messages: [] }), text: async () => '{}' });
for (const s of d.scripts) { if (s.type === 'module' || s.type === 'application/ld+json' || s.src) continue;
  if (s.hasAttribute('data-nx-core')) w.eval(src.replace('var _entryPromise = maybeRotateEntry();', 'var _entryPromise = Promise.resolve();').replace('var _bootPromise = boot();', 'var _bootPromise = Promise.resolve();'));
  else if (s.textContent.trim()) w.eval(s.textContent); }
(async () => {
  await new Promise(r => setTimeout(r, 150));
  eq(w.eval('LANG'), 'en', 'English is the default');
  w.eval('applyRegionLanguages()'); eq(w.eval('JSON.stringify(LANG_ALLOWED)'), '["en","fr","am"]', 'the region offers English, French and Amharic');
  w.eval('setLang("am", { silent: true })'); eq(w.eval('LANG'), 'am', 'switched to Amharic'); eq(d.documentElement.getAttribute('lang'), 'am', 'the document language is am');
  eq(w.eval('t("Home")'), 'ዋና ገጽ', 'a label'); eq(w.eval('t("Minimum withdraw is ETB 5,000.")'), 'ዝቅተኛው ገንዘብ ማውጫ ETB 5,000 ነው።', 'a sentence template with its amount');
  eq(w.eval('t("Unauthorized")'), 'ፈቃድ የለም', 'a server message'); eq(w.eval('t("ETB 3,000 added to your wallet")'), 'ETB 3,000 ወደ ቦርሳዎ ተጨምሯል', 'a message with an amount');
  w.eval('STATE.page="home"; STATE.account={walletBalance:50000}; STATE.products=[{key:"a1",name:"Produit A",price:3000,cycle:90,expectedReturn:90000,dailyPayout:1000,isOpen:true}]; paintHome();'); await new Promise(r => setTimeout(r, 120));
  const card = d.querySelector('.v-rows'); ok(card && /ዋጋ/.test(card.textContent) && /ዕለታዊ ትርፍ/.test(card.textContent) && /ጠቅላላ ተመላሽ/.test(card.textContent), 'the product card reads in Amharic: ' + (card && card.textContent.replace(/\s+/g, ' ').trim()));
  ok(/ETB 3,000/.test(card.textContent), 'the amount keeps its Latin digits');
  w.eval('setLang("en", { silent: true })'); eq(w.eval('t("Home")'), 'Home', 'back to English');
  console.log(`PASS: Amharic (${n} checks)`); process.exit(0);
})().catch(e => { console.log('FAIL', e.stack || e); process.exit(1); });

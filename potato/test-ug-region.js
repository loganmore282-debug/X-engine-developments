'use strict';
// POTATO IS UGANDA: the region (ZMW, +260, nine digits, UTC+2), the phone formats a member may type, the login address, the money label, the Lusaka midnight / "today", the client's own
// offline defaults, and the clean-out of the older Cote d'Ivoire / Ethiopia / gateway periods (no leftover currency, dialling code, gateway or language in the code). The functions are LIFTED out of
// server.js and user-src/original_module.js and run: nothing is restated here.
const fs = require('fs'), assert = require('node:assert/strict');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const client = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); }; const eq = (a, b, m) => { n++; assert.deepStrictEqual(a, b, m); };
function fnSource(text, name) {
  let start = text.indexOf(`async function ${name}(`); if (start === -1) start = text.indexOf(`function ${name}(`);
  if (start === -1) throw new Error('no such function: ' + name);
  let depth = 0;
  for (let k = text.indexOf('{', start); k < text.length; k++) { if (text[k] === '{') depth++; else if (text[k] === '}') { depth--; if (depth === 0) return text.slice(start, k + 1); } }
  throw new Error('unbalanced braces in ' + name);
}
// ---- the region table
const regBlock = /const POTATO_REGIONS = (\{[\s\S]*?\n\});/.exec(src)[1];
const REGIONS = new Function('return ' + regBlock)();
eq(Object.keys(REGIONS), ['zm'], 'Zambia is the only region');
eq(REGIONS.zm, { key: 'zm', name: 'Zambia', currency: 'ZMW', currencySymbol: 'ZMW', dialCode: '260', localLength: 9, localLengths: [9], prefixes: ['7', '9'], utcOffsetMin: 120, active: true, isDefault: true }, 'ZMW, +260, nine digits, prefix 7 or 9, UTC+2');
ok(/const DEFAULT_REGION_KEY = 'zm';/.test(src), "the default region key is 'zm'");
// ---- the server functions, with Zambia's region
const S = new Function(`
  const REGION = ${JSON.stringify(REGIONS.zm)};
  const currentRegion = () => REGION;
  const DEFAULT_REGION = REGION;
  const tsMillis = v => (!v ? 0 : typeof v.toMillis === 'function' ? v.toMillis() : v instanceof Date ? v.getTime() : 0);
  ${fnSource(src, 'currencyLabel')}
  ${fnSource(src, 'fmtMoney')}
  ${fnSource(src, 'localDigits')}
  ${fnSource(src, 'cleanPhone')}
  ${fnSource(src, 'phoneFormatHint')}
  ${fnSource(src, 'badPhoneMessage')}
  ${fnSource(src, 'regionUsesBareLocal')}
  ${fnSource(src, 'phoneToEmail')}
  ${fnSource(src, 'tzOffMs')}
  ${fnSource(src, 'eatNow')}
  ${fnSource(src, 'eatDayKey')}
  ${fnSource(src, 'eatNextMidnight')}
  ${fnSource(src, 'payoutDueAtMs')}
  return { fmtMoney, localDigits, cleanPhone, phoneFormatHint, badPhoneMessage, phoneToEmail, eatDayKey, eatNextMidnight, payoutDueAtMs, tzOffMs };
`)();
// ---- phone formats: 07..., +260..., 256..., nine digits (spaces, dashes and dots allowed)
for (const typed of ['0772123456', '+260772123456', '260772123456', '772123456', '0772 123 456', '+260 772-123-456', '(0772) 123.456', '0752123456', '0701234567', '+260 701 234 567', '0972123456', '+260972123456', '972123456', '0962 123 456'])
  eq(S.cleanPhone(typed), '+260' + typed.replace(/\D/g, '').replace(/^260/, '').replace(/^0/, ''), 'accepted: ' + typed);
for (const typed of ['', '12345', '077212345', '07721234567', '+2250707070707', '0507070707', '+260 1 772123456', '0772123456; drop', 'abc', '+26077212345', '0872123456', '+260072123456', '0172123456', '+260 211 123456'])
  eq(S.cleanPhone(typed), null, 'refused: ' + typed);
eq(S.phoneFormatHint(), { local: '07XXXXXXXX', intl: '+2607XXXXXXXX', name: 'Zambia' }, 'the format hint is 07XXXXXXXX or +2607XXXXXXXX');
ok(/Zambia/.test(S.badPhoneMessage()) && /07XXXXXXXX/.test(S.badPhoneMessage()) && /\+2607XXXXXXXX/.test(S.badPhoneMessage()), 'the bad-number message names Zambia and the format: ' + S.badPhoneMessage());
eq(S.phoneToEmail('0772123456'), '772123456@potato-platform.com', 'the login address is the nine digits');
eq(S.phoneToEmail('+260772123456'), '772123456@potato-platform.com', 'the same address however the number is typed');
// a number stored in an older period must not crash anything
eq(S.localDigits('+2250707070707'), null, 'a stored +225 number has no Zambian digits');
let threw = false; try { S.phoneToEmail('+2250707070707'); S.cleanPhone('+2250707070707'); S.fmtMoney(100, 'XOF'); S.fmtMoney('abc'); S.fmtMoney(null); } catch (e) { threw = true; } ok(!threw, 'a stored +225 phone or a stored XOF amount never throws');
// ---- money: "ZMW 23,000"
eq(S.fmtMoney(23000), 'ZMW 23,000', 'ZMW 23,000');
eq(S.fmtMoney(1234567), 'ZMW 1,234,567', 'full numbers, never "k" or "M"');
eq(S.fmtMoney(5.5), 'ZMW 5.50', 'cents only when there are some');
// ---- Lusaka time (UTC+2): the day, the midnight, the cashback schedule
eq(S.tzOffMs(), 2 * 3600 * 1000, 'the clock is two hours ahead of UTC');
const t = Date.UTC(2026, 2, 10, 22, 30);                       // 22:30 UTC = 00:30 on 11 March in Lusaka
eq(S.eatDayKey(new Date(t)), '2026-03-11', 'a payment at 22:30 UTC belongs to the 11th (Lusaka day)');
eq(S.eatDayKey(new Date(Date.UTC(2026, 2, 10, 21, 59))), '2026-03-10', 'and 21:59 UTC is still the 10th');
eq(new Date(S.eatNextMidnight(t)).toISOString(), '2026-03-11T22:00:00.000Z', 'the next Lusaka midnight is 22:00 UTC');
eq(new Date(S.eatNextMidnight(Date.UTC(2026, 2, 10, 21, 59))).toISOString(), '2026-03-10T22:00:00.000Z', 'a purchase just before midnight pays at that midnight');
eq(new Date(S.payoutDueAtMs(Date.UTC(2026, 2, 10, 12, 0), 1)).toISOString(), '2026-03-10T22:00:00.000Z', 'the first cashback is the first Lusaka midnight after the purchase');
eq(new Date(S.payoutDueAtMs(Date.UTC(2026, 2, 10, 12, 0), 3)).toISOString(), '2026-03-12T22:00:00.000Z', 'then one every midnight');
// ---- the app's own offline defaults
const C = new Function(`
  var STATE = { settings: {} };
  ${/var REGION = [^\n]*;/.exec(client)[0]}
  ${fnSource(client, 'cur')}
  ${fnSource(client, 'dial')}
  ${fnSource(client, 'dialPlus')}
  ${fnSource(client, 'formatPhoneDisplay')}
  ${fnSource(client, 'walletLocalPhone')}
  return { REGION, cur, dial, dialPlus, formatPhoneDisplay, walletLocalPhone };
`)();
eq([C.REGION.key, C.REGION.currency, C.REGION.dialCode, C.REGION.localLength, C.REGION.utcOffsetMin], ['zm', 'ZMW', '260', 9, 120], 'the app starts as Zambia even offline');
eq([C.cur(), C.dial(), C.dialPlus()], ['ZMW', '260', '+260'], 'ZMW, 260, +260');
eq(C.formatPhoneDisplay('+260772123456'), '+260 772 123 456', 'a number is shown +260 772 123 456');
eq(C.formatPhoneDisplay('0772123456'), '+260 772 123 456', 'also from 07...');
eq(C.walletLocalPhone('+260772123456'), '0772123456', 'a saved wallet shows with its leading zero');
threw = false; try { C.formatPhoneDisplay('+2250707070707'); C.walletLocalPhone('+2250707070707'); C.formatPhoneDisplay(''); C.formatPhoneDisplay(null); } catch (e) { threw = true; } ok(!threw, 'the app never throws on a stored +225 number');
// ---- the older periods are gone from the code
const files = { 'server.js': src, 'user-src/original_module.js': client, 'user-src/index.html': fs.readFileSync(__dirname + '/user-src/index.html', 'utf8'), 'admin-src/index.html': fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8'),
  'pay-logos.js': fs.readFileSync(__dirname + '/pay-logos.js', 'utf8') };
// the payment gateways are gone: no file of theirs, and no word of them in the sources (the member's recharge is manual, MTN / Airtel numbers set in admin)
for (const gone of ['marzpay.js', 'pesajet.js', 'user-src/gp-pay.js']) ok(!fs.existsSync(__dirname + '/' + gone), gone + ' is deleted');
for (const [f, text] of Object.entries(files)) {
  const bare = text.replace(/data:[a-z/+.-]+;base64,[A-Za-z0-9+/=]+/g, '');   // pictures and fonts are not words
  const clean = bare.split('\n').filter(l => !/gateway leftovers of an older version/.test(l)).join('\n');   // the one line that hides old gateway setting names from phones
  for (const [re, what] of [[/FCFA|\bXOF\b/, 'FCFA / XOF'], [/\bWave\b/, 'Wave'], [/\+225|\b225\d{8,}/, '+225'], [/C[oô]te d.Ivoire|Ivory|Ivorian/i, "Cote d'Ivoire"], [/Telebirr|Ethiopia|\bETB\b|\+251/, 'Ethiopia'], [/Orange Money/, 'Orange Money'], [/marzpay|pesajet|tavupay|lworxpay|obpay|\/deposit\/callback|ptGpStart|gpPay/i, 'a payment gateway']])
    ok(!re.test(clean), f + ' has no ' + what);
}
console.log('ug region: ' + n + ' checks passed');

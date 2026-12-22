'use strict';
// POTATO IS UGANDA: the region (UGX, +256, nine digits, UTC+3), the phone formats a member may type, the login address, the money label, the Kampala midnight / "today", the client's own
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
eq(Object.keys(REGIONS), ['ug'], 'Uganda is the only region');
eq(REGIONS.ug, { key: 'ug', name: 'Uganda', currency: 'UGX', currencySymbol: 'UGX', dialCode: '256', localLength: 9, localLengths: [9], prefixes: ['7'], utcOffsetMin: 180, active: true, isDefault: true }, 'UGX, +256, nine digits, prefix 7, UTC+3');
ok(/const DEFAULT_REGION_KEY = 'ug';/.test(src), "the default region key is 'ug'");
// ---- the server functions, with Uganda's region
const S = new Function(`
  const REGION = ${JSON.stringify(REGIONS.ug)};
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
// ---- phone formats: 07..., +256..., 256..., nine digits (spaces, dashes and dots allowed)
for (const typed of ['0772123456', '+256772123456', '256772123456', '772123456', '0772 123 456', '+256 772-123-456', '(0772) 123.456', '0752123456', '0701234567', '+256 701 234 567'])
  eq(S.cleanPhone(typed), '+256' + typed.replace(/\D/g, '').replace(/^256/, '').replace(/^0/, ''), 'accepted: ' + typed);
for (const typed of ['', '12345', '077212345', '07721234567', '+2250707070707', '0507070707', '+256 1 772123456', '0772123456; drop', 'abc', '+25677212345', '0872123456', '+256072123456'])
  eq(S.cleanPhone(typed), null, 'refused: ' + typed);
eq(S.phoneFormatHint(), { local: '07XXXXXXXX', intl: '+2567XXXXXXXX', name: 'Uganda' }, 'the format hint is 07XXXXXXXX or +2567XXXXXXXX');
ok(/Uganda/.test(S.badPhoneMessage()) && /07XXXXXXXX/.test(S.badPhoneMessage()) && /\+2567XXXXXXXX/.test(S.badPhoneMessage()), 'the bad-number message names Uganda and the format: ' + S.badPhoneMessage());
eq(S.phoneToEmail('0772123456'), '772123456@potato-platform.com', 'the login address is the nine digits');
eq(S.phoneToEmail('+256772123456'), '772123456@potato-platform.com', 'the same address however the number is typed');
// a number stored in an older period must not crash anything
eq(S.localDigits('+2250707070707'), null, 'a stored +225 number has no Ugandan digits');
let threw = false; try { S.phoneToEmail('+2250707070707'); S.cleanPhone('+2250707070707'); S.fmtMoney(100, 'XOF'); S.fmtMoney('abc'); S.fmtMoney(null); } catch (e) { threw = true; } ok(!threw, 'a stored +225 phone or a stored XOF amount never throws');
// ---- money: "UGX 23,000"
eq(S.fmtMoney(23000), 'UGX 23,000', 'UGX 23,000');
eq(S.fmtMoney(1234567), 'UGX 1,234,567', 'full numbers, never "k" or "M"');
eq(S.fmtMoney(5.5), 'UGX 5.50', 'cents only when there are some');
// ---- Kampala time (UTC+3): the day, the midnight, the cashback schedule
eq(S.tzOffMs(), 3 * 3600 * 1000, 'the clock is three hours ahead of UTC');
const t = Date.UTC(2026, 2, 10, 21, 30);                       // 21:30 UTC = 00:30 on 11 March in Kampala
eq(S.eatDayKey(new Date(t)), '2026-03-11', 'a payment at 21:30 UTC belongs to the 11th (Kampala day)');
eq(S.eatDayKey(new Date(Date.UTC(2026, 2, 10, 20, 59))), '2026-03-10', 'and 20:59 UTC is still the 10th');
eq(new Date(S.eatNextMidnight(t)).toISOString(), '2026-03-11T21:00:00.000Z', 'the next Kampala midnight is 21:00 UTC');
eq(new Date(S.eatNextMidnight(Date.UTC(2026, 2, 10, 20, 59))).toISOString(), '2026-03-10T21:00:00.000Z', 'a purchase just before midnight pays at that midnight');
eq(new Date(S.payoutDueAtMs(Date.UTC(2026, 2, 10, 12, 0), 1)).toISOString(), '2026-03-10T21:00:00.000Z', 'the first cashback is the first Kampala midnight after the purchase');
eq(new Date(S.payoutDueAtMs(Date.UTC(2026, 2, 10, 12, 0), 3)).toISOString(), '2026-03-12T21:00:00.000Z', 'then one every midnight');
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
eq([C.REGION.key, C.REGION.currency, C.REGION.dialCode, C.REGION.localLength, C.REGION.utcOffsetMin], ['ug', 'UGX', '256', 9, 180], 'the app starts as Uganda even offline');
eq([C.cur(), C.dial(), C.dialPlus()], ['UGX', '256', '+256'], 'UGX, 256, +256');
eq(C.formatPhoneDisplay('+256772123456'), '+256 772 123 456', 'a number is shown +256 772 123 456');
eq(C.formatPhoneDisplay('0772123456'), '+256 772 123 456', 'also from 07...');
eq(C.walletLocalPhone('+256772123456'), '0772123456', 'a saved wallet shows with its leading zero');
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

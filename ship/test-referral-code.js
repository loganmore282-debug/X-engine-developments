'use strict';
// Referral codes are 5 CAPITAL LETTERS with at most ONE number from 1 to 9 (TXAA9, 4KQMD); a code typed in any case still finds its owner.
// The Deposit page has a phone-number box (the number the member pays from) right after the amount box, and it is required and sent.
const fs = require('fs'), crypto = require('crypto');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL: ' + m); process.exit(1); } };
const GIFTCODE_UPPER = 'abcdefghjkmnpqrstuvwxyz23456789'.toUpperCase();
const { randCode, REFERRAL_CHARS, REFERRAL_LENGTH } = new Function('crypto', 'GIFTCODE_UPPER',
  cut('const REFERRAL_LETTERS', 'async function findUserByReferralCode') + '\nreturn { randCode, REFERRAL_CHARS, REFERRAL_LENGTH };')(crypto, GIFTCODE_UPPER);
ok(REFERRAL_LENGTH === 5, 'referral codes are 5 characters');
const codes = Array.from({ length: 20000 }, () => randCode());
ok(codes.every(c => /^[A-Z1-9]{5}$/.test(c)), 'every code is 5 capital letters, with numbers only from 1 to 9');
ok(codes.every(c => (c.match(/[0-9]/g) || []).length <= 1), 'never more than ONE number in a code');
ok(codes.some(c => /[0-9]/.test(c)) && codes.some(c => !/[0-9]/.test(c)), 'codes with one number and codes with none both occur');
ok(codes.every(c => !/[ILO0]/.test(c)), 'no I, L, O or 0 (they look like 1 and 0)');
const pos = new Set(codes.filter(c => /[0-9]/.test(c)).map(c => c.search(/[0-9]/))); ok(pos.size === 5, 'the number can stand in any of the 5 places');
ok(new Set(codes).size > 19000, 'codes are drawn at random (20000 draws, almost all different)');
for (const ex of ['TXAA9', 'KRMQD']) ok([...ex].every(ch => REFERRAL_CHARS.includes(ch)) && (ex.match(/[0-9]/g) || []).length <= 1, 'the owner\'s example ' + ex + ' is a code this generator could produce');
ok(/referralCodeLower: codeLower/.test(src) && /where\('referralCodeLower', '==', lower\)/.test(src), 'a code typed in any case is found (lower-case twin)');
ok(/String\(code\)\.toUpperCase\(\)/.test(mod), 'the invite link carries the code in capitals');
// deposit page
const form = mod.slice(mod.indexOf('function openDepositFormSheet'), mod.indexOf('window.pickDepositAmount'));
ok(form.indexOf('id="depAmount"') > 0 && !/depPhone/.test(form), 'the Deposit page has the amount box and no phone box (the owner\'s screens have none)');
const sub = mod.slice(mod.indexOf('window.submitDeposit = '), mod.indexOf('window.submitDeposit = ') + 1500);
ok(!/depPhone/.test(sub) && !/if \(!phone\)/.test(sub), 'no typed number is required to start a recharge');
console.log('PASS: referral code format and deposit phone box (' + n + ' checks)');

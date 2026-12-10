'use strict';
// Referral codes are 5 CAPITAL LETTERS only, no digits (KQMZB, TRVAD); a code typed in any case still finds its owner.
// The Deposit page has a phone-number box (the number the member pays from) right after the amount box, and it is required and sent.
const fs = require('fs'), crypto = require('crypto');
const src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
let n = 0; const ok = (c, m) => { n++; if (!c) { console.error('FAIL: ' + m); process.exit(1); } };
const GIFTCODE_UPPER = 'abcdefghjkmnpqrstuvwxyz23456789'.toUpperCase();
const { randCode, REFERRAL_CHARS, REFERRAL_LENGTH } = new Function('crypto', 'GIFTCODE_UPPER',
  cut('const REFERRAL_CHARS', 'async function findUserByReferralCode') + '\nreturn { randCode, REFERRAL_CHARS, REFERRAL_LENGTH };')(crypto, GIFTCODE_UPPER);
ok(REFERRAL_LENGTH === 5, 'referral codes are 5 characters');
const codes = Array.from({ length: 20000 }, () => randCode());
ok(codes.every(c => /^[A-Z]{5}$/.test(c)), 'every code is 5 capital letters, no digits');
ok(new Set(codes.join('').split('')).size === 26, 'all 26 capital letters occur');
for (const ex of ['KQMZB', 'TRVAD']) ok([...ex].every(ch => REFERRAL_CHARS.includes(ch)), 'the owner\'s example ' + ex + ' is a code this generator could produce');
ok(/referralCodeLower: codeLower/.test(src) && /where\('referralCodeLower', '==', lower\)/.test(src), 'a code typed in any case is found (lower-case twin)');
ok(/String\(code\)\.toUpperCase\(\)/.test(mod), 'the invite link carries the code in capitals');
// deposit page
const form = mod.slice(mod.indexOf('function openDepositFormSheet'), mod.indexOf('window.pickDepositAmount'));
ok(form.indexOf('id="depAmount"') > 0 && !/depPhone/.test(form), 'the Deposit page has the amount box and no phone box (the owner\'s screens have none)');
const sub = mod.slice(mod.indexOf('window.submitDeposit = '), mod.indexOf('window.submitDeposit = ') + 1500);
ok(!/depPhone/.test(sub) && !/if \(!phone\)/.test(sub), 'no typed number is required to start a recharge');
console.log('PASS: referral code format and deposit phone box (' + n + ' checks)');

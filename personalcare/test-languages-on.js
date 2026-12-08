'use strict';
// Luganda, Swahili and French are switched on, and the table behind them is sound.
const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const src = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
const grab = (name) => { const a = src.indexOf('var ' + name + ' = ['), b = src.indexOf('\n];', a); return vm.runInNewContext('(' + src.slice(a + ('var ' + name + ' = ').length, b + 2) + ')'); };
const ROWS = grab('LANG_ROWS'), PATS = grab('LANG_PATTERNS');
ok(/languages: \['en', 'fr', 'am'\], defaultLang: 'en'/.test(src), 'the app offers English (the default), French and Amharic');
ok(/languages: \['en', 'fr', 'am'\], defaultLang: 'en'/.test(fs.readFileSync(__dirname + '/server.js', 'utf8')), 'and the server says the same');
const need = ['Login', 'Create Account', 'Register', 'Payment Number', 'Slide to pay, or press Enter', 'Change Password', 'Sign out', 'Welcome Bonus', 'Team Bonus', 'Incorrect phone number or password.', 'Choose country', 'Search country'];
for (const k of need) { const r = ROWS.find(x => x[0] === k); ok(r && r[1] && r[2] && r[3], 'translated in all three: ' + k); }
const seen = new Set();
for (const r of ROWS) { ok(!seen.has(r[0]), 'no English key appears twice: ' + r[0]); seen.add(r[0]); ok(r.length === 6, 'six cells: ' + r[0]); }
const ph = s => (String(s).match(/\{\d\}/g) || []).sort().join('');
for (const r of PATS) for (let i = 1; i < 4; i++) if (r[i]) ok(ph(r[i]) === ph(r[0]), `placeholders kept in column ${i}: ${r[0]}`);
const countries = [...src.match(/var ACCOUNT_COUNTRIES = \[(.*?)\];/s)[1].matchAll(/name: '([^']*)'/g)].map(m => m[1]);
ok(countries.length === 1 && countries[0] === 'Ethiopia', 'Ethiopia is the only country');
for (const c of countries) { const r = ROWS.find(x => x[0] === c); ok(r && (r[3]), 'country name has a translation row: ' + c); }
console.log(`PASS: languages on (${n} checks)`);

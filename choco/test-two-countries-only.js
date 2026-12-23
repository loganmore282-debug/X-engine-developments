#!/usr/bin/env node
// Choco runs in exactly TWO countries, defined in code (not a country editor): Uganda (ug) and Côte d'Ivoire (ci). This pins that shape so a
// third country, a regions collection or a free-form country editor cannot creep in, and that no gateway we do not use is wired in.
'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const server = fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8');
const member = fs.readFileSync(path.join(__dirname, 'user-src/original_module.js'), 'utf8');
const panel = fs.readFileSync(path.join(__dirname, 'admin-src/index.html'), 'utf8');
const pick = (src, re) => { const m = re.exec(src); assert.ok(m, 'not found: ' + re); return m[0]; };
// the server's region table
const block = pick(server, /const REGIONS = Object\.freeze\(\{[\s\S]*?\n\}\);\nconst REGION_KEYS/);
const keys = [...block.matchAll(/^  ([a-z]{2}): Object\.freeze\(\{/gm)].map(m => m[1]);
assert.deepEqual(keys, ['ug', 'ci'], 'the server defines exactly ug and ci');
assert.match(block, /ug: Object\.freeze\(\{[^]*?currency: 'UGX'[^]*?dialCode: '256'[^]*?utcOffsetMin: 180[^]*?defaultLang: 'en'/, 'Uganda: UGX, +256, UTC+3, English');
assert.match(block, /ci: Object\.freeze\(\{[^]*?currency: 'XOF'[^]*?dialCode: '225'[^]*?utcOffsetMin: 0[^]*?defaultLang: 'fr'/, "Côte d'Ivoire: XOF/FCFA, +225, UTC+0, French");
assert.match(server, /const DEFAULT_REGION_KEY = 'ci'/, "records with no country belong to Côte d'Ivoire (Petro's data)");
// the member app's table
const mk = [...pick(member, /var REGION_TABLE = \{[\s\S]*?\n\};/).matchAll(/^  ([a-z]{2}): \{/gm)].map(m => m[1]);
assert.deepEqual(mk, ['ug', 'ci'], 'the member app lists exactly ug and ci');
// no country editor, no regions collection, no entry/share-host lookups, no gateways we do not use
assert.doesNotMatch(server, /app\.(?:post|get)\('\/admin\/regions(?:\/|')/, 'no country editor routes');
assert.doesNotMatch(server, /db\.collection\('regions'\)/, 'no regions collection');
assert.doesNotMatch(member, /\/public\/(?:entry|share-host)/);
assert.doesNotMatch(server + member + panel, new RegExp('lipa' + 'pay', 'i'), 'no LipaPay');
assert.doesNotMatch(server, /'254':\s*\{ code: 'KE'/, 'no Kenya market');
// the admin switch
assert.match(panel, /id="regionSwitch"/, 'the admin has the country switch');
assert.deepEqual([...pick(panel, /const ADMIN_REGIONS = \[[\s\S]*?\n\];/).matchAll(/key: '([a-z]{2})'/g)].map(m => m[1]), ['ug', 'ci'], 'the admin lists exactly ug and ci');
console.log('Choco two-country shape (exactly Uganda and Côte d\'Ivoire, no country editor, no stray gateway): pass');

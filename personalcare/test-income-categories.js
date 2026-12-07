'use strict';
// Income page: one list of the member's own plans, no tabs and no Locking badge.
const fs = require('node:fs'), assert = require('node:assert/strict');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8'), src = fs.readFileSync(__dirname + '/server.js', 'utf8');
const html = fs.readFileSync(__dirname + '/user-src/index.html', 'utf8');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const p = mod.indexOf('function paintAssets(){'), pe = mod.indexOf('\n}\n', p);
const body = mod.slice(p, pe);
ok(!/=== tab/.test(body) && !/ckIsWage|invCategory|STATE\.products/.test(body) && /STATE\.investments/.test(body), 'Income is one list of the member\'s own plans (no tabs)');
ok(!/ck-oc-wst|ck-oc-wmul|Locked|Released/.test(mod) && !/ck-oc-wst|ck-oc-wmul/.test(html), 'no Locking badge in the app or its styles');
ok(/category: 'income', granted: true/.test(src), 'an admin activation is hourly income');
ok(/commissionPending: isFirstInvestment, category: 'income'/.test(src), 'a purchase is stamped hourly income');
console.log(`PASS: income list (${n} checks)`);

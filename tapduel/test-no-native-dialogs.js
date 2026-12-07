'use strict';
// No browser pop-ups ("<site> says") anywhere in the apps: no alert(), confirm() or prompt() in the sources (the admin has its own in-page boxes: askOk, askText, askInfo).
// (The install prompt is a different thing: ev.prompt() on the browser's install event.)
//   node test-no-native-dialogs.js
const fs = require('fs'), assert = require('node:assert/strict');
let n = 0;
for (const f of ['admin-src/index.html', 'user-src/index.html', 'user-src/original_module.js', 'tools/main1.js', 'tools/main2.js', 'tools/main3.js', 'tools/main4.js', 'tools/td_raw.js']) {
  const t = fs.readFileSync(__dirname + '/' + f, 'utf8'), hits = [];
  t.split('\n').forEach((l, i) => { const m = l.match(/(^|[^A-Za-z0-9_.$])(alert|confirm|prompt)\s*\(/); if (m && !/^\s*(\/\/|\*|\/\*)/.test(l)) hits.push((i + 1) + ': ' + l.trim().slice(0, 90)); });
  n++; assert.deepStrictEqual(hits, [], f + ' still uses a browser pop-up');
}
const adm = fs.readFileSync(__dirname + '/admin-src/index.html', 'utf8'); n++; assert.ok(/function askBox/.test(adm) && /const askText/.test(adm) && /const askInfo/.test(adm), 'the in-page boxes exist');
console.log('PASS: no browser pop-ups (' + n + ' checks)');

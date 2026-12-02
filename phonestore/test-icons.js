'use strict';
// The seven icons the owner drew (Share, Income, Team, My on the bottom bar; Messages, Personal information, About us on My) are traced from his pictures: one filled
// path each in currentColor; and every drawn icon of the bar and of the My list is the same optical size.
const fs = require('node:fs'), assert = require('node:assert/strict');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const block = (name) => { const a = mod.indexOf('var ' + name + ' = {'); return mod.slice(a, mod.indexOf('\n};', a)); };
const nav = block('NAV_ICON_SVG'), menu = block('CK_MENU_ICONS');
// Every drawn icon of the bottom bar and of the My list is the SAME optical size: its box is cut to the drawing, and the width and height give the same area
// (about 21 px on the bar, 20 px in the list), so a wide card and a tall bottle weigh the same and nothing looks big next to something small.
const sizes = [];
for (const [map, src, target] of [['bar', nav, 21], ['list', menu, 20]]) {
  const re = /\n  (\w+): '<svg viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)" width="([\d.]+)" height="([\d.]+)" aria-hidden="true"[^>]*><path fill="currentColor"/g; let m, found = 0;
  while ((m = re.exec(src))) {
    found++; const [, key, , , vw, vh, w, h] = m; const area = Math.sqrt(w * h), long = Math.max(w, h);
    ok(Math.abs(area - target) / target < 0.08, map + '.' + key + ': same optical size (' + area.toFixed(1) + ' px, wanted ' + target + ')');
    ok(Math.abs(w / h - vw / vh) / (vw / vh) < 0.02, map + '.' + key + ': the box keeps the drawing\'s proportions');
    ok(long <= 27.5, map + '.' + key + ': not wider than 27 px (' + long.toFixed(1) + ')');
    sizes.push(key);
  }
  ok(found >= (map === 'bar' ? 5 : 9), map + ': every drawn icon was checked (' + found + ')');
}
for (const key of ['share', 'assets', 'network', 'account', 'mail', 'person', 'about']) {
  const m = new RegExp("\\n  " + key + ": '<svg [^']*><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"(M[^\"]+)\"/></svg>',").exec(nav + menu);
  ok(m && m[1].length > 800 && !/NaN|undefined/.test(m[1]) && /C/.test(m[1]), key + ': a traced outline in currentColor');
}
console.log(`PASS: owner icons (${n} checks)`);

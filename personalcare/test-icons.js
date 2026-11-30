'use strict';
// The seven icons the owner drew (Share, Income, Team, My on the bottom bar; Messages, Personal information, About us on My) are traced from his pictures:
// one filled path each in currentColor, inside the same box size the earlier icons had, so every place keeps its size and the active/inactive colours still apply.
const fs = require('node:fs'), assert = require('node:assert/strict');
const mod = fs.readFileSync(__dirname + '/user-src/original_module.js', 'utf8');
let n = 0; const ok = (c, m) => { n++; assert.ok(c, m); };
const block = (name) => { const a = mod.indexOf('var ' + name + ' = {'); return mod.slice(a, mod.indexOf('\n};', a)); };
const nav = block('NAV_ICON_SVG'), menu = block('CK_MENU_ICONS');
const BOX = { share: ['19.5', '19.9', nav], assets: ['17.0', '17.0', nav], network: ['20.2', '18.1', nav], account: ['20.2', '20.6', nav], mail: ['22.4', '18.1', menu], person: ['22.4', '15.9', menu], about: ['20.9', '19.9', menu] };
for (const [key, [w, h, src]] of Object.entries(BOX)) {
  const m = new RegExp("\\n  " + key + ": '<svg viewBox=\"0 0 ([\\d.]+) ([\\d.]+)\" width=\"" + w.replace('.', '\\.') + "\" height=\"" + h.replace('.', '\\.') + "\" aria-hidden=\"true\" preserveAspectRatio=\"xMidYMid meet\"><path fill=\"currentColor\" fill-rule=\"evenodd\" d=\"(M[^\"]+)\"/></svg>',").exec(src);
  ok(m, key + ': one traced path in currentColor, drawn in the same ' + w + ' x ' + h + ' box as before');
  ok(m[3].length > 800 && !/NaN|undefined/.test(m[3]) && /C/.test(m[3]), key + ': a real outline');
  ok(Number(m[1]) > 100 && Number(m[2]) > 100, key + ': the drawing keeps the picture\'s own size and proportions (' + m[1] + ' x ' + m[2] + ')');
}
console.log(`PASS: owner icons (${n} checks)`);

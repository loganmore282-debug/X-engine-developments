'use strict';
// Server-side French for Côte d'Ivoire members. The member app keeps ONE translation table (LANG_ROWS / LANG_PATTERNS in
// user-src/original_module.js, English sentence -> French). This module reads the French column of that same table, so the
// server's own sentences -- API messages, the statement PDF, push texts -- say exactly what the app says. Uganda is English: the
// server's source text is English, so nothing is looked up for it.
//
// build-core.js writes i18n-fr.json next to this file on every build (so a deploy that only has the built files still works);
// without it the table is read straight from user-src/original_module.js (development).
const fs = require('fs'), path = require('path'), vm = require('vm');
const FR_INDEX = 3; // [english, lg, sw, fr, rw, nyn, am]
function fromSource(file) {
  const src = fs.readFileSync(file, 'utf8');
  const a = src.indexOf('// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - BEGIN ====');
  const b = src.indexOf('// ==== I18N TABLE: SHARED WITH THE ADMIN PANEL - END ====');
  if (a < 0 || b < a) throw new Error('translation table markers not found');
  const out = vm.runInNewContext('var LANG_CODES=["en","lg","sw","fr","rw","nyn","am"];' + src.slice(a, b) + ';({ rows: LANG_ROWS, pats: LANG_PATTERNS })', {}, { timeout: 5000 });
  return pack(out.rows, out.pats);
}
function pack(rows, pats) {
  const exact = {}, patterns = [];
  for (const r of rows) { const en = r[0], fr = r[FR_INDEX]; if (typeof fr === 'string' && fr && fr !== '=' && fr !== en) exact[en] = fr; }
  for (const r of pats) { const en = r[0], fr = r[FR_INDEX]; if (typeof fr === 'string' && fr && fr !== '=' && fr !== en) patterns.push([en, fr]); }
  return { exact, patterns };
}
let TABLE = null, PATS = null;
function load() {
  if (TABLE) return;
  try {
    const j = path.join(__dirname, 'i18n-fr.json');
    TABLE = fs.existsSync(j) ? JSON.parse(fs.readFileSync(j, 'utf8')) : fromSource(path.join(__dirname, 'user-src', 'original_module.js'));
  } catch (e) { console.error('i18n-server: no French table (' + e.message + '); French messages fall back to English'); TABLE = { exact: {}, patterns: [] }; }
  PATS = TABLE.patterns.map(([en, fr]) => {
    const parts = String(en).split(/\{(\d+)\}/);
    let src = '^', order = [], literal = 0;
    for (let i = 0; i < parts.length; i++) {
      if (i % 2) { order.push(Number(parts[i])); src += '([\\s\\S]+?)'; }
      else { literal += parts[i].length; src += parts[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    }
    return { re: new RegExp(src + '$'), order, fr, literal };
  }).sort((x, y) => y.literal - x.literal);
}
// English sentence -> French (unchanged when the table has no entry).
function toFrench(s) {
  if (typeof s !== 'string' || !s) return s;
  load();
  if (Object.prototype.hasOwnProperty.call(TABLE.exact, s)) return TABLE.exact[s];
  for (const p of PATS) {
    const m = p.re.exec(s);
    if (!m) continue;
    return p.fr.replace(/\{(\d+)\}/g, (_, n) => { const at = p.order.indexOf(Number(n)); return at >= 0 ? m[at + 1] : ''; });
  }
  return s;
}
// Language of a region definition ('en' | 'fr').
function langOf(region) { return (region && region.defaultLang) || 'en'; }
function tr(s, region) { return langOf(region) === 'fr' ? toFrench(s) : s; }
module.exports = { toFrench, tr, langOf, pack, fromSource, hasFrench: () => { load(); return Object.keys(TABLE.exact).length; } };

'use strict';
// Turns pasted text into game rows (time, home, away, league, tip, odds). Used by the admin panel (browser) and by test/parse.test.js (node).
(function (root) {
  const TEAMS = /^(.+?)\s+(?:vs\.?|v|[-\u2013\u2014])\s+(.+)$/i;
  const TEAMS_TIP = /^(.+?)\s+(?:vs\.?|v)\s+(.+?)\s+[-\u2013\u2014:|]\s+(.+)$/i;
  const SEP = /\s*[|;\t\u2022\u00b7]\s*/;
  const hasTeams = l => TEAMS.test(l) || /\s(?:vs\.?|v)\s/i.test(l);
  // ---------- dates: 2026-12-23, 23/12, 23/12/2026, 23.12.2026, 23 Dec, Dec 23, Tue 23 Dec, today, tomorrow, yesterday ----------
  const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'], WD = '(?:(?:mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)[a-z]*\\.?,?\\s+)?';
  const ISO = new RegExp('(^|[^\\d])(\\d{4})-(\\d\\d)-(\\d\\d)(?!\\d)'), DMY = new RegExp('(^|[^\\d.])' + WD.replace('(?:', '(?:') + '(\\d{1,2})[/.](\\d{1,2})[/.](\\d{4}|\\d{2})(?![\\d.]\\d)', 'i');
  const SHORT = new RegExp('(^|[^\\d./])' + WD + '(\\d{1,2})/(\\d{1,2})(?![\\d/.])', 'i');
  const DMON = new RegExp('(^|[^a-z0-9])' + WD + '(\\d{1,2})(?:st|nd|rd|th)?\\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?(?:,?\\s+(\\d{4}))?(?![a-z0-9])', 'i');
  const MOND = new RegExp('(^|[^a-z0-9])' + WD + '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?(?![a-z0-9:])', 'i');
  const REL = /(^|[^a-z0-9])(today|tomorrow|yesterday)(?![a-z0-9])/i;
  const pad = n => String(n).padStart(2, '0');
  const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const todayIso = () => new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);   // Uganda
  // a real calendar date, or '' when it is not one (31/02)
  function mk(y, m, d) { y = +y; m = +m; d = +d; if (y < 100) y += 2000; const iso = y + '-' + pad(m) + '-' + pad(d); return m >= 1 && m <= 12 && d >= 1 && d <= 31 && new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso ? iso : ''; }
  // no year written: the nearest sensible one (23/12 read in December is this December; 02/01 read in December is next January)
  function yearless(m, d, base) { const by = +base.slice(0, 4); let iso = mk(by, m, d); if (!iso) return ''; if (iso < addDays(base, -180)) iso = mk(by + 1, m, d); else if (iso > addDays(base, 185)) iso = mk(by - 1, m, d); return iso; }
  // finds one date in a piece of text: { iso, text without it } or null. shortOk: allow 23/12 (a tip such as "1/2" must not become a date)
  function takeDate(s, base, shortOk) {
    let m;
    const cut = x => (s.slice(0, x.index + (x[1] || '').length) + ' ' + s.slice(x.index + x[0].length)).replace(/\s+/g, ' ').trim();
    if ((m = ISO.exec(s))) return { iso: mk(m[2], m[3], m[4]), rest: cut(m) };
    if ((m = DMY.exec(s))) return { iso: mk(m[4], m[3], m[2]), rest: cut(m) };
    if ((m = DMON.exec(s))) return { iso: m[4] ? mk(m[4], MON.indexOf(m[3].toLowerCase()) + 1, m[2]) : yearless(MON.indexOf(m[3].toLowerCase()) + 1, m[2], base), rest: cut(m) };
    if ((m = MOND.exec(s))) return { iso: m[4] ? mk(m[4], MON.indexOf(m[2].toLowerCase()) + 1, m[3]) : yearless(MON.indexOf(m[2].toLowerCase()) + 1, m[3], base), rest: cut(m) };
    if ((m = REL.exec(s))) return { iso: addDays(base, { yesterday: -1, today: 0, tomorrow: 1 }[m[2].toLowerCase()]), rest: cut(m) };
    if (shortOk && (m = SHORT.exec(s))) return { iso: yearless(+m[3], +m[2], base), rest: cut(m) };
    return null;
  }
  function record(fields, base, headDate) {
    let fs = fields.map(f => f.replace(/[\[\]()]/g, ' ').trim()).filter(Boolean), time = '', odds = '', date = headDate || '', badDate = false;
    // a date written on the game: in front of the teams a short 23/12 counts too, after them only a full one
    { const first = fs.findIndex(f => hasTeams(f)); for (let i = 0; i < fs.length; i++) { const d = takeDate(fs[i], base, first < 0 || i < first || (i === first && false)); if (d) { if (d.iso) date = d.iso; else badDate = true; fs[i] = d.rest; break; } } }
    const ampm = fs.some(f => /\d:[0-5]\d\s*(am|pm)\b/i.test(f));   // 8:00 PM would read as 08:00: ask for 24-hour time instead of guessing
    // kick-off time: HH:MM
    for (let i = 0; i < fs.length && !time; i++) { const m = /(^|[^\d.])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/.exec(fs[i]); if (m) { time = m[2].padStart(2, '0') + ':' + m[3]; fs[i] = (fs[i].slice(0, m.index + m[1].length) + ' ' + fs[i].slice(m.index + m[0].length)).trim(); } }
    fs = fs.filter(Boolean);
    // odds: after @ / "odds", else a field that is only a decimal, else a decimal at the very end
    const take = (i, re) => { const m = re.exec(fs[i]); if (!m) return false; odds = m[1]; fs[i] = (fs[i].slice(0, m.index) + ' ' + fs[i].slice(m.index + m[0].length)).trim(); return true; };
    for (let i = fs.length - 1; i >= 0 && !odds; i--) take(i, /(?:@|\bodds?\b\s*:?)\s*(\d{1,3}(?:\.\d{1,2})?)(?!\d)/i);
    for (let i = fs.length - 1; i >= 0 && !odds; i--) if (/^\d{1,3}\.\d{1,2}$/.test(fs[i])) { odds = fs[i]; fs[i] = ''; }
    // a number at the very end is the odds only if it is not part of the tip ("Over 2.5", "Under 3.5", "Handicap -1.5")
    if (!odds && fs.length && !/\b(over|under|o|u|ah|handicap)\s*[-+]?\s*\d{1,3}\.\d{1,2}$/i.test(fs[fs.length - 1]) && !/[-+]\s*\d{1,3}\.\d{1,2}$/.test(fs[fs.length - 1])) take(fs.length - 1, /(?:^|\s)(\d{1,3}\.\d{1,2})$/);
    fs = fs.filter(Boolean);
    // teams
    let ti = fs.findIndex(f => hasTeams(f)), home = '', away = '', tipIn = '';
    if (ti >= 0) {
      let m = fs.length === 1 ? TEAMS_TIP.exec(fs[ti]) : null;
      if (m) { home = m[1].trim(); away = m[2].trim(); tipIn = m[3].trim(); } else { m = TEAMS.exec(fs[ti]) || /^(.+?)\s+(?:vs\.?|v)\s+(.+)$/i.exec(fs[ti]); if (m) { home = m[1].trim(); away = m[2].trim(); } }
    }
    const before = ti >= 0 ? fs.slice(0, ti) : fs, after = ti >= 0 ? fs.slice(ti + 1) : [];
    let league = '', tip = tipIn;
    if (after.length) { tip = (tip ? tip + ' ' : '') + after.join(' '); league = before.join(' '); }
    else if (!tip && before.length === 1) tip = before[0];
    else if (!tip && before.length > 1) { league = before[0]; tip = before.slice(1).join(' '); }
    else league = before.join(' ');
    const row = { time, home, away, league, tip, odds, date };
    row.why = badDate ? 'that date is not a real day' : ampm ? 'use 24-hour time, for example 20:00' : !time ? 'no kick-off time' : !home || !away ? 'no teams (use "A vs B")' : !tip ? 'no tip' : !/^\d{1,3}(\.\d{1,2})?$/.test(odds) || Number(odds) < 1.01 ? 'no odds' : '';
    row.ok = !row.why; return row;
  }
  // base: today's date (YYYY-MM-DD) so "23/12" and "tomorrow" are read from the right day
  function parse(text, base) {
    base = /^\d{4}-\d\d-\d\d$/.test(base || '') ? base : todayIso();
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()), blocks = []; let cur = [], head = '';
    const flush = () => { if (cur.length) { blocks.push({ b: cur, head }); cur = []; } };
    for (const l of lines) {
      if (!l) { flush(); continue; }
      // a line with only a date ("Tue 23 Dec", "23/12/2026", "Tomorrow:") is a heading: the games under it are on that day
      const hd = !hasTeams(l) && takeDate(l, base, true); if (hd && !/\d:\d\d|\d\.\d\d/.test(hd.rest) && !hd.rest.replace(/[\s:\-\u2013\u2014|,.]+/g, '').length && hd.iso) { flush(); head = hd.iso; continue; }
      cur.push(l);
    }
    flush();
    const rows = [];
    for (const { b, head: h } of blocks) {
      if (b.length > 1 && b.filter(hasTeams).length <= 1) rows.push(record(b.flatMap(l => l.split(SEP)), base, h));   // one game written over several lines
      else for (const l of b) rows.push(record(l.split(SEP), base, h));                                              // one game per line
    }
    const out = rows.slice(0, 60); out.cut = Math.max(0, rows.length - 60); return out;   // the admin tells how many were left out
  }
  const api = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ktParse = api;
})(typeof window !== 'undefined' ? window : this);

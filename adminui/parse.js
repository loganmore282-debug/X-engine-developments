'use strict';
// Turns pasted text into game rows (time, home, away, league, tip, odds). Used by the admin panel (browser) and by test/parse.test.js (node).
(function (root) {
  const TEAMS = /^(.+?)\s+(?:vs\.?|v|[-\u2013\u2014])\s+(.+)$/i;
  const TEAMS_TIP = /^(.+?)\s+(?:vs\.?|v)\s+(.+?)\s+[-\u2013\u2014:|]\s+(.+)$/i;
  const SEP = /\s*[|;\t\u2022\u00b7]\s*/;
  const hasTeams = l => TEAMS.test(l) || /\s(?:vs\.?|v)\s/i.test(l);
  function record(fields) {
    let fs = fields.map(f => f.replace(/[\[\]()]/g, ' ').trim()).filter(Boolean), time = '', odds = '';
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
    const row = { time, home, away, league, tip, odds };
    row.why = ampm ? 'use 24-hour time, for example 20:00' : !time ? 'no kick-off time' : !home || !away ? 'no teams (use "A vs B")' : !tip ? 'no tip' : !/^\d{1,3}(\.\d{1,2})?$/.test(odds) || Number(odds) < 1.01 ? 'no odds' : '';
    row.ok = !row.why; return row;
  }
  function parse(text) {
    const lines = String(text || '').replace(/\r/g, '').split('\n').map(l => l.trim()), blocks = []; let cur = [];
    for (const l of lines) { if (l) cur.push(l); else if (cur.length) { blocks.push(cur); cur = []; } } if (cur.length) blocks.push(cur);
    const rows = [];
    for (const b of blocks) {
      if (b.length > 1 && b.filter(hasTeams).length <= 1) rows.push(record(b.flatMap(l => l.split(SEP))));   // one game written over several lines
      else for (const l of b) rows.push(record(l.split(SEP)));                                              // one game per line
    }
    const out = rows.slice(0, 60); out.cut = Math.max(0, rows.length - 60); return out;   // the admin tells how many were left out
  }
  const api = { parse };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ktParse = api;
})(typeof window !== 'undefined' ? window : this);

'use strict';
const { parse } = require('../adminui/parse'); let pass = 0, fail = 0; const eq = (a, b, m) => { if (JSON.stringify(a) === JSON.stringify(b)) pass++; else { fail++; console.log('FAIL', m, JSON.stringify(a), '!=', JSON.stringify(b)); } };
const f = r => [r.time, r.home, r.away, r.league, r.tip, r.odds];
let r = parse('20:00 | Premier League | Liverpool vs Spurs | Both teams to score | 1.72\n21:45 | Serie A | Inter vs Napoli | Over 2.5 goals | 1.85');
eq(r.length, 2, 'two lines'); eq(f(r[0]), ['20:00', 'Liverpool', 'Spurs', 'Premier League', 'Both teams to score', '1.72'], 'pipe format'); eq(r[1].ok, true, 'second ok');
r = parse('20:00 Liverpool vs Spurs - Over 2.5 goals @ 1.85'); eq(f(r[0]), ['20:00', 'Liverpool', 'Spurs', '', 'Over 2.5 goals', '1.85'], 'single line with @');
r = parse('Premier League | 20:00 | Arsenal - Chelsea | Over 1.5 goals | 1.35'); eq(f(r[0]), ['20:00', 'Arsenal', 'Chelsea', 'Premier League', 'Over 1.5 goals', '1.35'], 'league first, dash between teams');
r = parse('20:00 Premier League\nLiverpool vs Spurs\nBoth teams to score @1.72\n\n21:45 Serie A\nInter v Napoli\nOver 2.5 goals @1.85'); eq(r.length, 2, 'blocks'); eq(f(r[1]), ['21:45', 'Inter', 'Napoli', 'Serie A', 'Over 2.5 goals', '1.85'], 'block format');
r = parse('Liverpool vs Spurs | BTTS | 1.72'); eq(r[0].ok, false, 'missing time flagged'); eq(r[0].why, 'no kick-off time', 'why time');
r = parse('9:30 | Ajax vs PSV | Over 2.5 | 1.60'); eq(f(r[0]), ['09:30', 'Ajax', 'PSV', '', 'Over 2.5', '1.60'], 'one-digit hour, no league');
r = parse('20:00 | Roma vs Lazio | Home win | 1.5'); eq(r[0].odds, '1.5', 'one-decimal odds');
r = parse('20:00 | Roma vs Lazio | Home win'); eq(r[0].ok, false, 'missing odds flagged');
r = parse('20:00 Man City vs Everton | Over 2.5 goals 1.40'); eq(f(r[0]), ['20:00', 'Man City', 'Everton', '', 'Over 2.5 goals', '1.40'], 'trailing odds after tip');
eq(parse('').length, 0, 'empty'); eq(parse('\n\n  \n').length, 0, 'blank');
eq(parse(Array.from({ length: 70 }, (_, i) => `20:00 | A${i} vs B${i} | tip | 1.5`).join('\n')).length, 60, 'capped at 60');
// a number that is part of the tip is not the odds; 12-hour times are not guessed
const P = t => parse(t)[0], ok = (c, m) => eq(!!c, true, m);
ok(P('20:00 | PL | Arsenal vs Chelsea | Over 2.5').why === 'no odds', 'a tip ending in a line is not read as odds');
ok(P('20:00 | PL | Arsenal vs Chelsea | Over 2.5 | 1.85').ok && P('20:00 | PL | Arsenal vs Chelsea | Over 2.5 | 1.85').odds === '1.85', 'tip + odds still read');
ok(/24-hour/.test(P('8:00 PM | PL | Arsenal vs Chelsea | Home win | 1.85').why), 'AM/PM time is refused, not misread');
ok(parse(Array.from({ length: 62 }, (_, i) => '20:00 | L | A' + i + ' vs B | Home win | 1.5').join('\n')).cut === 2, 'rows beyond 60 are counted');
// ---------- dates ----------
{ const B = '2026-12-22', d = t => parse(t, B).map(r => r.date);
  eq(d('Tue 23 Dec\n20:00 | Liverpool vs Spurs | Home win | 1.7\n21:45 | Inter vs Napoli | Over 2.5 | 1.85'), ['2026-12-23', '2026-12-23'], 'a date line covers the games under it');
  eq(d('24/12 20:00 | Arsenal vs Chelsea | Home win | 1.9'), ['2026-12-24'], 'dd/mm in front of the game');
  eq(d('20:00 | Arsenal vs Chelsea | Home win | 1.9 | 25/12/2026'), ['2026-12-25'], 'a full date after the teams');
  eq(d('2026-12-26 18:00 Everton vs Fulham - Draw @ 3.4'), ['2026-12-26'], 'a date written 2026-12-26');
  eq(d('18:00 | Everton vs Fulham | 27 Dec | Draw | 3.4'), ['2026-12-27'], 'day and month name');
  eq(d('Dec 28\n18:00 | Everton vs Fulham | Draw | 3.4'), ['2026-12-28'], 'month name first, as a heading');
  eq(d('Tomorrow\n18:00 | Everton vs Fulham | Draw | 3.4'), ['2026-12-23'], 'tomorrow');
  eq(d('Yesterday: \n18:00 | Everton vs Fulham | Draw | 3.4'), ['2026-12-21'], 'yesterday, with a colon');
  eq(d('02/01 20:00 | Roma vs Lazio | Home win | 1.5'), ['2027-01-02'], 'January read in December is next year');
  eq(d('20:00 | Roma vs Lazio | 1/2 | 2.2'), [''], 'a half-time/full-time tip 1/2 is not a date');
  eq(d('20:00 | Roma vs Lazio | Over 2.5 | 1.85'), [''], 'Over 2.5 is not a date');
  eq(d('20:00 | Roma vs Lazio | Home win | 1.85'), [''], 'no date means empty (the admin uses the open day)');
  const r = parse('31/02 20:00 | Roma vs Lazio | Home win | 1.85', B)[0]; eq(r.ok, false, 'an impossible date is flagged'); eq(r.why, 'that date is not a real day', 'why a bad date');
  eq(d('Wed 23 Dec\n20:00 | A vs B | x | 1.5\n\nThu 24 Dec\n20:00 | C vs D | y | 1.6'), ['2026-12-23', '2026-12-24'], 'two date headings');
  const tm = parse('Wed 23 Dec 20:00 | Arsenal vs Chelsea | Home win | 1.9', B)[0]; eq([tm.date, tm.time, tm.home], ['2026-12-23', '20:00', 'Arsenal'], 'weekday, date and time on one line'); }
console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);

'use strict';
// The team-name matcher and the tip checker (pure functions). Run: node test/livelib.test.js
const L = require('../apifootball');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
// names
ok(L.teamScore('Spurs', 'Tottenham Hotspur') >= 0.74, 'Spurs = Tottenham Hotspur');
ok(L.teamScore('Man City', 'Manchester City') >= 0.74, 'Man City = Manchester City');
ok(L.teamScore('Man Utd', 'Manchester United') >= 0.74, 'Man Utd = Manchester United');
ok(L.teamScore('Atlético Madrid', 'Atletico Madrid') === 1, 'accents ignored');
ok(L.teamScore('Real Madrid', 'Real Sociedad') < 0.74, 'Real Madrid is not Real Sociedad');
ok(L.teamScore('Manchester City', 'Manchester United') < 0.74, 'City is not United');
ok(L.teamScore('Inter', 'Inter Milan') >= 0.74 && L.teamScore('Bayern', 'Bayern Munich') >= 0.74, 'short names fit');
ok(L.teamScore('Liverpool FC', 'Liverpool') === 1 && L.teamScore('', 'Liverpool') === 0, 'FC dropped, empty is 0');
// matching a game to fixtures
const fx = (id, time, home, away, league) => ({ id, date: '2026-12-20', time, home, away, league: league || 'L', s: 'NS', m: null, h: null, a: null });
const day = [fx(1, '20:00', 'Liverpool', 'Tottenham Hotspur', 'Premier League'), fx(2, '20:00', 'Everton', 'Fulham'), fx(3, '21:45', 'Inter', 'Napoli', 'Serie A'), fx(4, '03:00', 'Liverpool', 'Tottenham Hotspur', 'Friendly')];
let c = L.candidates({ home: 'Liverpool', away: 'Spurs', time: '20:00' }, day);
ok(c.auto && c.auto.id === 1, 'game is matched to the 20:00 fixture, not the 03:00 one');
c = L.candidates({ home: 'Inter', away: 'Napoli', time: '22:00' }, day); ok(c.auto && c.auto.id === 3, 'an hour off still matches');
c = L.candidates({ home: 'Arsenal', away: 'Chelsea', time: '20:00' }, day); ok(c.auto === null && c.list.length > 0, 'no fit: nothing auto-linked, a list to pick from');
c = L.candidates({ home: 'Liverpool', away: 'Spurs', time: '20:00' }, [fx(7, '20:00', 'Liverpool', 'Tottenham Hotspur'), fx(8, '20:10', 'Liverpool', 'Tottenham Hotspur')]); ok(c.auto === null, 'two equal fits: not guessed');
c = L.candidates({ home: 'Liverpool', away: 'Spurs', time: '20:00' }, day, 'napoli'); ok(c.list.length === 1 && c.list[0].id === 3, 'search narrows the list');
// tips
const T = (tip, h, a, exp, home = 'Liverpool', away = 'Tottenham Hotspur') => ok(L.tipResult(tip, home, away, h, a) === exp, `"${tip}" ${h}-${a} -> ${exp} (got ${L.tipResult(tip, home, away, h, a)})`);
T('1', 2, 1, 'won'); T('1', 1, 1, 'lost'); T('X', 1, 1, 'won'); T('2', 0, 1, 'won'); T('Home win', 3, 0, 'won'); T('Away win', 3, 0, 'lost'); T('Draw', 0, 0, 'won');
T('Liverpool to win', 2, 0, 'won'); T('Liverpool to win', 0, 2, 'lost'); T('Spurs', 0, 2, 'won'); T('Tottenham to win', 1, 0, 'lost');
T('1X', 1, 1, 'won'); T('1X', 0, 1, 'lost'); T('X2', 0, 0, 'won'); T('12', 2, 2, 'lost'); T('12', 3, 2, 'won'); T('Home or draw', 0, 0, 'won'); T('Liverpool or draw', 0, 1, 'lost'); T('Draw or Spurs', 1, 2, 'won');
T('Over 2.5', 2, 1, 'won'); T('Over 2.5 goals', 1, 1, 'lost'); T('Under 2.5', 1, 1, 'won'); T('Under 3.5', 3, 1, 'lost'); T('o1.5', 1, 1, 'won'); T('Over 2', 1, 1, 'void'); T('Over 0.5', 0, 0, 'lost');
T('BTTS', 1, 1, 'won'); T('Both teams to score', 2, 0, 'lost'); T('BTTS No', 2, 0, 'won'); T('GG', 0, 0, 'lost'); T('NG', 0, 0, 'won'); T('Both teams to score - No', 1, 1, 'lost');
T('Draw no bet Liverpool', 1, 1, 'void'); T('DNB Home', 2, 1, 'won'); T('DNB 2', 2, 1, 'lost');
// unclear tips stay for the admin
for (const t of ['Over 2.5 and BTTS', '1X & Over 1.5', 'Over 0.5 first half', 'Handicap -1', 'Asian handicap +1.5', 'Correct score 2-1', 'Over 8.5 corners', 'Anytime scorer Salah', 'To win to nil', 'Over 2.5 goals + Home win', '', 'Banana']) T(t, 2, 1, null);
ok(L.tipResult('1', 'A', 'B', null, 1) === null && L.tipResult('1', 'A', 'B', 'x', 1) === null, 'no score yet -> no decision');
// the fixture shape
const f = L.fixture({ fixture: { id: 9, date: '2026-12-20T20:00:00+03:00', status: { short: 'AET', elapsed: 120 } }, league: { name: 'Cup' }, teams: { home: { name: 'A' }, away: { name: 'B' } }, goals: { home: 3, away: 2 }, score: { fulltime: { home: 2, away: 2 } } });
ok(f.id === 9 && f.time === '20:00' && f.date === '2026-12-20' && f.h === 2 && f.a === 2 && f.s === 'AET', 'extra time uses the 90-minute score');
const f2 = L.fixture({ fixture: { id: 10, date: '2026-12-20T20:00:00+03:00', status: { short: '1H', elapsed: 33 } }, league: {}, teams: { home: { name: 'A' }, away: { name: 'B' } }, goals: { home: 1, away: 0 }, score: { fulltime: { home: null, away: null } } });
ok(f2.h === 1 && f2.a === 0 && f2.m === 33, 'a live game uses the running score');
// tips that are not plain match results must be left for the admin
const TR = (tip, h, a) => L.tipResult(tip, 'Arsenal', 'Brighton', h, a);
ok(TR('Arsenal over 1.5', 1, 1) === null, 'a team total (Arsenal over 1.5) is not graded as match goals');
ok(TR('Brighton under 0.5', 1, 0) === null, 'a team total (Brighton under 0.5) is not graded');
ok(TR('Arsenal -1', 1, 0) === null && TR('Arsenal 2-0', 2, 0) === null, 'handicaps and scores are left for the admin');
ok(TR('Over 3.5 Yellow', 2, 2) === null && TR('Over 0.5 1T', 1, 0) === null, 'over lines on cards / half time are not graded as goals');
ok(TR('Over 2.75', 2, 1) === null, 'a quarter line is left for the admin');
ok(TR('Over 2.5 goals', 2, 1) === 'won' && TR('Under 2.5', 2, 1) === 'lost' && TR('Over 2', 1, 1) === 'void', 'plain over / under still decided');
ok(TR('Arsenal', 2, 0) === 'won' && TR('Arsenal or draw', 0, 1) === 'lost' && TR('Both teams to score', 1, 1) === 'won', 'plain 1X2 / double chance / BTTS still decided');
// different spellings of the same match (from the owner's real list)
const FX = (home, away, time, league) => ({ id: 7, home, away, time, league }), FIT = (g, f) => require('../apifootball').fit(g, f).ok;
ok(FIT({ home: 'Imishli FK', away: 'Sabah FK', time: '13:30', league: 'Azerbaijan Premier League' }, FX('Imisli FK', 'Sabah FA', '13:30', 'Premyer Liqa')), 'Imishli / Imisli and Sabah FK / Sabah FA are the same match');
ok(FIT({ home: 'Shafa Baku', away: 'Qarabag', time: '17:00', league: 'x' }, FX('Shafa Baku', 'Garabag', '17:00', 'y')), 'Qarabag / Garabag (one letter different) still matches');
ok(FIT({ home: 'SHB Da Nang', away: 'Cong An Ha Noi', time: '14:00', league: 'V.League 1' }, FX('Da Nang', 'Công An Nhân Dân', '14:00', 'V.League 1')), 'one club exact + same league + same kick-off matches although the other club has a different official name');
ok(!FIT({ home: 'SHB Da Nang', away: 'Cong An Ha Noi', time: '14:00', league: 'V.League 1' }, FX('Da Nang', 'Công An Nhân Dân', '17:30', 'V.League 1')), 'the same names at a different kick-off are NOT matched on the weak rule');
ok(!FIT({ home: 'Real Madrid', away: 'Barcelona', time: '20:00', league: 'La Liga' }, FX('Real Madrid', 'Atletico Madrid', '20:00', 'La Liga')), 'a different opponent is never matched');
ok(!FIT({ home: 'Arsenal', away: 'Chelsea', time: '17:00', league: 'EPL' }, FX('Aston Villa', 'Chelsea', '17:00', 'EPL')), 'Arsenal is not Aston Villa');
console.log(fail ? `FAILED ${fail} (${pass} ok)` : `all ${pass} checks pass`); process.exit(fail ? 1 : 0);

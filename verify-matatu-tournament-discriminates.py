#!/usr/bin/env python3
"""Do the Matatu tournament tests notice when the tournaments break?
Each mutation breaks ONE thing in the source (the rules, the server, the phone screens or the admin page), rebuilds what has to be rebuilt, runs the test that
guards it and restores the files.  The control (no change) must PASS (not be caught); every real mutation must be CAUGHT (the test exits non-zero).
Run from this folder:  python3 verify-matatu-tournament-discriminates.py [engine|server|phone|admin|fee]...   (needs NODE_PATH to reach `npm root -g`; slow: the
phone and admin groups rebuild the app for every mutation, about 2 minutes each).  Do not edit files in this folder while it runs.
Left out on purpose: removing the "players >= capacity" line in joinCore changes nothing a member can see, because the status check right above it already refuses
a join once the last place is taken (the line is a second lock on the same door)."""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__))
def P(*a): return os.path.join(HERE, *a)
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:80] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
IDENT = lambda t: t

ENGINE = 'tournament-engine.js'
SERVER = 'tournaments.js'
MP = 'tools/mt_tour.js'
PORT = 'tools/mt_port.js'
CSS = 'tools/mt_tour.css'
ADM = 'admin-src/index.html'

# (group, file, name, mutation, the test that must catch it)
M = [
 # ---------------- the pure rules ----------------
 ('engine', ENGINE, 'control (no change)', IDENT, 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'any number of players is accepted (not only powers of two)', swap("&& (n & (n - 1)) === 0;", ";"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the limit is 8192 players, not 4096', swap("MAX_CAP = 4096;", "MAX_CAP = 8192;"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the group stage has 2 rounds, not 3', swap("name: 'Group Stage', players: cap, rounds: 3 }", "name: 'Group Stage', players: cap, rounds: 2 }"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the semi-finals are named wrongly', swap("players === 4 ? 'Semi-finals'", "players === 4 ? 'Semi final'"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the number of games is one too many', swap("(cap / 2 - 1); };", "(cap / 2); };"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the draw ignores the seed', swap("const x = sha(seed + '|g|' + a), y = sha(seed + '|g|' + b);", "const x = sha('|g|' + a), y = sha('|g|' + b);"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the draw depends on the order the players joined', swap("const order = uids.slice().sort(", "const order = uids.slice().sort(() => 0 && "), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the last round-robin round repeats a game', swap("[[0, 3], [1, 2]]];", "[[0, 1], [2, 3]]];"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the group table puts the player with fewer wins first', swap("(y.wins - x.wins) ||", "(x.wins - y.wins) ||"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the card margin is ignored in the group table', swap("|| (y.margin - x.margin) ||", "|| 0 ||"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'three players qualify from each group', swap("r.qualified = i < 2;", "r.qualified = i < 3;"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'group-mates meet in the first knockout round', swap("A.push([qual[k].first, qual[k + 1].second]);", "A.push([qual[k].first, qual[k].second]);"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'a group\'s winner and runner-up can meet before the final (same half)', swap("B.push([qual[k + 1].first, qual[k].second]);", "A.push([qual[k + 1].first, qual[k].second]);"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the next round pairs the wrong winners', swap("for (let i = 0; i + 1 < winners.length; i += 2)", "for (let i = 0; i + 1 < winners.length; i += 1)"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the fixed 0/1 choice is always 0', swap("% 2;\n// the champion's prize", "% 2 * 0;\n// the champion's prize"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the champion\'s prize is rounded up', swap("const payout = Math.floor(Math.max(0, pool) * p / 100);", "const payout = Math.ceil(Math.max(0, pool) * p / 100);"), 'test-matatu-tournament-engine.js'),
 ('engine', ENGINE, 'the house fee is rounded on its own (payout + house is not the pool)', swap("house: Math.max(0, pool) - payout };", "house: Math.floor(Math.max(0, pool) * (100 - p) / 100) };"), 'test-matatu-tournament-engine.js'),
 ('engine', SERVER, 'the default Rookie fee is UGX 1,500', swap("{ id: 'rookie', name: 'Rookie', fee: 1000, cap: 4, on: true }", "{ id: 'rookie', name: 'Rookie', fee: 1500, cap: 4, on: true }"), 'test-matatu-tournament-engine.js'),

 # ---------------- the server: money, registration, the bracket ----------------
 ('server', SERVER, 'control (no change)', IDENT, 'test-matatu-tournament.js'),
 ('server', SERVER, 'joining does not take the fee', swap("-t.fee, { type: 'tournament_fee'", "0, { type: 'tournament_fee'"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'leaving does not give the fee back', swap("'tl:' + tid + ':' + uid + ':' + p.n, t.fee, {", "'tl:' + tid + ':' + uid + ':' + p.n, 0, {"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'leaving is allowed after registration closed', swap("if (t.status !== 'open') return [409, 'Registration is closed. You can no longer leave this tournament.'", "if (false) return [409, 'Registration is closed. You can no longer leave this tournament.'"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the same member can join twice', swap("if (t.players.has(uid)) return [409, 'You have already joined this tournament.', { code: 'JOINED' }];", ""), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the first-deposit rule is skipped', swap("if (R.needsDeposit && !((u.totalDeposited || 0) > 0)) return", "if (false) return"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the champion is paid the whole pool', swap("const pool = t.fee * t.joined, s = T.split(pool, t.champPct)", "const pool = t.fee * t.joined, s = T.split(pool, 100)"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the champion is paid nothing', swap("'tw:' + t.id, t.payout, {", "'tw:' + t.id, 0, {"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the prize shown to members is wrong', swap("prize: T.split(t.fee * t.cap, t.champPct).payout, house:", "prize: T.split(t.fee * t.cap, 100).payout, house:"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'a no-show gets no walkover (nobody wins)', swap("return finishMatch(t, m, A ? m.a : m.b, 'walkover');", "return finishMatch(t, m, null, 'walkover');"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the owner\'s cancel does not refund', swap("kind + ':' + t.id + ':' + p.uid + ':' + p.n, t.fee, {", "kind + ':' + t.id + ':' + p.uid + ':' + p.n, 0, {"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'staff (not only the owner) may save the tournaments', swap("app.post('/admin/tournaments/save', async (req, res) => {\n    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');", "app.post('/admin/tournaments/save', async (req, res) => {\n    if (false) return err(res, 401, 'Unauthorized');"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'anybody may cancel a tournament', swap("app.post('/admin/tournaments/cancel', async (req, res) => {\n    if (!verifyOwner(req)) return err(res, 401, 'Unauthorized');", "app.post('/admin/tournaments/cancel', async (req, res) => {\n    if (false) return err(res, 401, 'Unauthorized');"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the champion\'s share can be set under 50%', swap("b.champPct === undefined ? 75 : b.champPct, 50, 100,", "b.champPct === undefined ? 75 : b.champPct, 0, 100,"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'an answer says the tournament\'s state instead of success (the app broke on this)', swap("    out.status = 'success';", "    out.status = t.status;"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'tournaments off still lets members join', swap("if (!R.enabled) return [", "if (false) return ["), 'test-matatu-tournament.js'),

 # ---------------- the phone screens ----------------
 ('phone', MP, 'control (no change)', IDENT, 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the share link has no invite code', swap("'/reg?code=' + encodeURIComponent(String((S.acct || {}).referralCode || '').toLowerCase()) + '&tour='", "'/reg?x=1&tour='"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the share link does not name the tournament', swap("+ '&tour=' + encodeURIComponent(typeId || '')", "+ ''"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'players are shown without thousands separators', swap("var trN = function(n){ return String(Math.round(Number(n) || 0)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, ','); };", "var trN = function(n){ return String(Math.round(Number(n) || 0)); };"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'joining takes the fee without asking', swap("onclick=\"' + (bal + 0.5 >= i.fee ? 'trAsk(\\'join\\')' : 'go(\\'deposit\\')') + '\"", "onclick=\"' + (bal + 0.5 >= i.fee ? 'trJoin()' : 'go(\\'deposit\\')') + '\""), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'a shared link is not opened after signing in', swap("var tp = trLinkType(); if (!tp || !S.uid) return;", "var tp = ''; if (!tp || !S.uid) return;"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the tournament stays in the address bar', swap("q.delete('tour'); var rest", "var rest"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, '"Back to the tournament" goes to the lobby', swap("_td.view = null; _tr.sig = ''; _td.phase = 'tour'; tdRender();", "_td.view = null; _tr.sig = ''; _td.phase = 'lobby'; tdRender();"), 'test-matatu-tournament-ui.js'),
 ('phone', CSS, 'the 2x lobby list is pulled to the top again (the old tournaments selector)', swap(".td-lobby.tr-lob>*{order:1;}", ".td-lobby>.td-h4,.td-lobby>.td-hist{order:1;}"), 'test-matatu-tournament-ui.js'),
 ('phone', CSS, 'the tournament page cannot scroll (it froze)', swap('.td-ov[data-phase="tour"] .td-main{overflow-y:auto;', '.td-ov[data-phase="tour"] .td-main{overflow-y:hidden;'), 'test-matatu-tournament-ui.js'),
 ('phone', CSS, 'the tournament page has no side space (edge to edge)', swap('overscroll-behavior:contain;padding:4px 14px calc(28px', 'overscroll-behavior:contain;padding:4px 0 calc(28px'), 'test-matatu-tournament-ui.js'),
 ('phone', CSS, 'the words of the tournament buttons sit on the left', swap('.tr-btn{display:flex;align-items:center;justify-content:center;', '.tr-btn{display:flex;align-items:center;justify-content:flex-start;'), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'joining takes the fee at once as well as asking', swap("no: 'Cancel', onOk: function(){ trJoin(); } });", "no: 'Cancel', onOk: function(){ trJoin(); } }); trJoin();"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'leaving happens at once as well as asking', swap("no: 'Stay', onOk: function(){ trLeave(); } });", "no: 'Stay', onOk: function(){ trLeave(); } }); trLeave();"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the join prompt has the wrong buttons', swap("ok: 'Yes, join', no: 'Cancel'", "ok: 'Yes', no: 'No'"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the Share this tournament button is not centered (old button style)', swap('''class="tr-btn" onclick="trShare()">''', '''class="td-btn alt" onclick="trShare()">'''), 'test-matatu-tournament-ui.js'),
 ('server', SERVER, 'nobody is told to play when a round opens', swap("alertMembers(uids, { type: 'tour', tag: 'td-tour-' + t.id,", "alertMembers([], { type: 'tour', tag: 'td-tour-' + t.id,"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'only one of the two players of a game is told to play', swap("for (const m of list) { uids.push(m.a, m.b); } const st", "for (const m of list) { uids.push(m.a); } const st"), 'test-matatu-tournament.js'),
 ('server', SERVER, 'the champion is not told they won', swap("alertMembers([t.champion], {", "alertMembers([], {"), 'test-matatu-tournament.js'),
 ('phone', CSS, 'the bar jumps (no slide)', swap("transition:width .9s cubic-bezier(.22,.8,.24,1);", "transition:none;"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the bar of the tournament page is not animated', swap("  trBars(main); trPollStart();", "  trPollStart();"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the tournament page says Loading instead of using the loader', swap("main.innerHTML = '<div class=\"tr-pg\"><div class=\"nomore\"><i class=\"spk\"></i></div></div>'; trFetch();", "main.innerHTML = '<div class=\"tr-pg\"><div class=\"td-empty\">Loading the tournament...</div></div>'; trFetch();"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the tournaments list says Loading instead of using the loader', swap("main.innerHTML = head + '<div class=\"nomore\"><i class=\"spk\"></i></div></div>'; trListLoad();", "main.innerHTML = head + '<div class=\"td-empty\">Loading the tournaments...</div></div>'; trListLoad();"), 'test-matatu-tournament-ui.js'),
 ('phone', CSS, 'the Find player button hangs over the entry fees again', swap(".td-lobby .td-cta{position:relative;bottom:auto;}", ""), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the join prompt title is long again (two lines)', swap("title: 'Join ' + i.name + '?'", "title: 'Join the ' + i.name + ' tournament?'"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the leave prompt title is long again (two lines)', swap("title: 'Leave tournament?'", "title: 'Leave this tournament and get your joining fee back?'"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the Play button does nothing', swap("var r = await post('/tour/play', { id: i.id });", "var r = { status: 'success', serverNow: Date.now() };"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the game does not open on the table when it starts', swap("if (m && m.status === 'live' && m.seat) { trEnterGame(r, m); return; }", ""), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the list shows the wrong prize (the fee)', swap("<b>' + trMoney(t.prize) + '</b><em class=\"tr-pill'", "<b>' + trMoney(t.fee) + '</b><em class=\"tr-pill'"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, '"How it works" loses a line', swap("'Group competitions begin.', ", ""), 'test-matatu-tournament-ui.js'),
 ('phone', PORT, 'a tournament game shows a pot in its top bar', swap("+ (v.tour ? '<div class=\"mt-pot tr\"><small>' + esc(v.tour.name) + '</small><b>' + esc(v.tour.stage) + '</b></div>' : '<div class=\"mt-pot\">", "+ (false ? '' : '<div class=\"mt-pot\">"), 'test-matatu-tournament-ui.js'),
 ('phone', PORT, 'the result of a tournament game offers Play again', swap("(v.tour ? '<button type=\"button\" class=\"td-cta\" onclick=\"trBack()\">'", "(false ? '<button type=\"button\" class=\"td-cta\" onclick=\"trBack()\">'"), 'test-matatu-tournament-ui.js'),
 ('phone', PORT, 'the League switch is missing from the lobby', swap("main.innerHTML = '<div class=\"td-lobby\">' + trSwitch() + '<section class=\"td-hero\">'", "main.innerHTML = '<div class=\"td-lobby\"><section class=\"td-hero\">'"), 'test-matatu-tournament-ui.js'),
 ('phone', 'tools/mt_conn.js', 'the quit sheet of a tournament game talks about an entry fee', swap("(v.tour ? 'You lose this game and the other player wins it.' : 'You lose your entry fee and the other player takes the pot.')", "'You lose your entry fee and the other player takes the pot.'"), 'test-matatu-tournament-ui.js'),
 ('phone', MP, 'the group table header is called "hd" again (it clashes with the page header and loses its grid)', swap('<div class="tr-tr th">', '<div class="tr-tr hd">'), 'test-matatu-tournament-ui.js'),

 # ---------------- the 2x house fee (25%, set once) ----------------
 ('fee', 'matatu.js', 'control (no change)', IDENT, 'test-matatu-fee25.js'),
 ('fee', 'matatu.js', 'the fee is set to the wrong number', swap("{ tapDuelFeePct: 25, tapDuelFee25Set: true }", "{ tapDuelFeePct: 20, tapDuelFee25Set: true }"), 'test-matatu-fee25.js'),
 ('fee', 'matatu.js', 'it is set at every start (the owner\'s own change is overwritten)', swap("if (sd.exists && !(sd.data() || {}).tapDuelFee25Set) {", "if (sd.exists) {"), 'test-matatu-fee25.js'),
 ('fee', 'matatu.js', 'the flag is not stored (set again at every start)', swap("{ tapDuelFeePct: 25, tapDuelFee25Set: true }", "{ tapDuelFeePct: 25 }"), 'test-matatu-fee25.js'),
 ('fee', 'matatu.js', 'a brand-new database is changed too', swap("if (sd.exists && !(sd.data() || {}).tapDuelFee25Set) {", "if (!(sd.exists && (sd.data() || {}).tapDuelFee25Set)) {"), 'test-matatu-fee25.js'),

 # ---------------- the admin page ----------------
 ('admin', ADM, 'control (no change)', IDENT, 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the champion\'s amount is rounded up on the page', swap("champ = Math.floor(pool*pct/100)", "champ = Math.ceil(pool*pct/100)"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the house fee text does not follow the share', swap("$('tourHousePct').textContent = Math.max(0, 100-pct());", "$('tourHousePct').textContent = 25;"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the "On" box is not saved', swap("on: tr.querySelector('.tn-on').checked });", "on: true });"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'a fee under UGX 500 is not refused by the page', swap("if (!/^\\d+$/.test(fee) || +fee<500)", "if (!/^\\d+$/.test(fee))"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the same name twice is not refused', swap("if (names.has(name.toLowerCase())){", "if (false){"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'Remove does nothing', swap("b.onclick=()=>{ b.closest('tr').remove(); calc(); }", "b.onclick=()=>{ calc(); }"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, '"Put back the original ten" puts back a wrong fee', swap("['rookie','Rookie',1000,4]", "['rookie','Rookie',1500,4]"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'an empty tournament has a Cancel and refund button', swap("(t.joined>0&&!['cancelled','done'].includes(t.status))?", "(!['cancelled','done'].includes(t.status))?"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'Cancel and refund does not ask first', swap("if(!await askOk(`Cancel the ${b.dataset.tname} tournament?", "if(false&&!await askOk(`Cancel the ${b.dataset.tname} tournament?"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the Tournaments tab is shown to staff', swap("'settingsTab', 'tournamentsTab', 'duelsTab']", "'settingsTab', 'duelsTab']"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the Games tab is shown to staff', swap("'settingsTab', 'tournamentsTab', 'duelsTab']", "'settingsTab', 'tournamentsTab']"), 'test-matatu-tournament-admin.js'),
 ('admin', ADM, 'the dashboard asks the owner-only Matatu totals as staff (signs staff out)', swap("if(SESSION_ROLE==='owner') api('/admin/tapduel').then(", "api('/admin/tapduel').then("), 'test-matatu-tournament-admin.js'),
]

def build(group):
    if group == 'phone':
        r = subprocess.run(['python3', 'assemble.py'], cwd=P('tools'), capture_output=True, text=True)
        r2 = subprocess.run(['node', 'build-core.js'], cwd=HERE, capture_output=True, text=True)
        return r.returncode == 0 and 'round-trip    : OK' in r2.stdout
    if group == 'admin':
        r = subprocess.run(['node', 'build-admin.js'], cwd=HERE, capture_output=True, text=True)
        return r.returncode == 0 and 'round-trip        : OK' in r.stdout
    return True

def run(test):
    r = subprocess.run(['node', test], cwd=HERE, capture_output=True, text=True, timeout=400)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if 'AssertionError' in l or l.startswith('FAIL') or 'Error:' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))

def main():
    want = set(a for a in sys.argv[1:] if a in ('engine', 'server', 'phone', 'admin', 'fee')) or {'engine', 'server', 'phone', 'admin', 'fee'}
    only = [a[7:] for a in sys.argv[1:] if a.startswith('--only=')]   # --only=text : the controls and the mutations whose name contains that text
    bad = 0; saved = {}
    try:
        for group, f, name, fn, test in M:
            if group not in want: continue
            if only and not name.startswith('control') and not any(x in name for x in only): continue
            path = P(f)
            if f not in saved: saved[f] = open(path, encoding='utf8').read()
            open(path, 'w', encoding='utf8').write(fn(saved[f]))
            built = build(group)
            if not built:
                caught, why = True, 'the build refused the change'
            else:
                code, why = run(test); caught = code != 0
            control = name.startswith('control'); good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-7s %-78s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', group, name, why[:70] if caught else ''), flush=True)
            open(path, 'w', encoding='utf8').write(saved[f])
    finally:
        for f, t in saved.items(): open(P(f), 'w', encoding='utf8').write(t)
        for g in ('phone', 'admin'):
            if g in want: build(g)
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

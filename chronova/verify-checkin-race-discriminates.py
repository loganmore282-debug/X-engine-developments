#!/usr/bin/env python3
"""Does test-checkin-race.js notice when the daily check-in can be paid more than once?
Each mutation breaks server.js in one way, runs the test, and restores the file.  The control (no change) must PASS
the test (not be caught); every real mutation must be CAUGHT (the test exits non-zero).
Run from this folder:  python3 verify-checkin-race-discriminates.py   (needs NODE_PATH to reach `npm root -g`)"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(HERE, 'server.js'); T = 'test-checkin-race.js'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
MUT = [
 ('control (no change)', lambda t: t),
 ('the check-in lock is removed (parallel taps all pass)', swap("await withLock('checkin:' + userId, () => db.runTransaction(async t => {", "await Promise.resolve().then(() => db.runTransaction(async t => {")),
 ('every tap gets its own lock (no mutual exclusion)', swap("withLock('checkin:' + userId, ()", "withLock('checkin:' + userId + Math.random(), ()")),
 ('the check inside the locked step is dropped', swap("      if (fresh.data().lastCheckinDate === todayKey) throw new Error('ALREADY_DONE');\n", "")),
 ('the check-in date is not saved', swap("        lastCheckinDate: todayKey, checkinStreak: newStreak,", "        checkinStreak: newStreak,")),
 ('the bonus is added twice', swap("        walletBalance:   FieldValue.increment(bonus),\n        lastCheckinDate", "        walletBalance:   FieldValue.increment(bonus * 2),\n        lastCheckinDate")),
 ('the day counter moves by two', swap("        checkinDays:     FieldValue.increment(1),", "        checkinDays:     FieldValue.increment(2),")),
 ('the streak never continues', swap("const newStreak = user.lastCheckinDate === yesterdayKey ? (user.checkinStreak || 0) + 1 : 1;", "const newStreak = 1;")),
 ('no history row is written', swap("        userId, type: 'checkin', description: `Daily bonus, day ${newStreak}`,", "        userId, type: 'checkin_x', description: `Daily bonus, day ${newStreak}`,")),
]
def run():
    r = subprocess.run(['node', T], cwd=HERE, capture_output=True, text=True, timeout=150)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if '❌' in l or 'SUITE CRASH' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))
def main():
    orig = open(S, encoding='utf8').read(); bad = 0
    try:
        for name, fn in MUT:
            open(S, 'w', encoding='utf8').write(fn(orig))
            code, why = run(); caught = code != 0; control = name.startswith('control')
            good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-62s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:90] if caught else ''))
    finally:
        open(S, 'w', encoding='utf8').write(orig)
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

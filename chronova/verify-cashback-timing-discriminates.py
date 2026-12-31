#!/usr/bin/env python3
"""Does test-cashback-timing.js notice when cashback timing can go wrong again?  Control must PASS; every mutation must be CAUGHT.
Left out on purpose: removing the `_payoutSweepBusy` guard changes nothing visible (overlapping sweeps are already made harmless by `_creditingPayouts` and `withLock`; it only saves wasted scans), so no test can tell.
Run: python3 verify-cashback-timing-discriminates.py   (NODE_PATH = npm root -g)"""
import os, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(H, 'server.js')
def sw(old, new):
    def f(t):
        assert t.count(old) == 1, (t.count(old), old[:70]); return t.replace(old, new)
    return f
M = [
 ('control (no change)', lambda t: t),
 ('records stamped with the moment the sweep ran', sw("const { date, time } = nowStr(dueMs);", "const { date, time } = nowStr();")),
 ('one lump record instead of one per day', sw("for (let k = fMade + 1; k <= newMade; k++) {", "for (let k = newMade; k <= newMade; k++) {")),
 ('the sweep runs once a minute again', sw("setInterval(runDailyPayouts, 1000);", "setInterval(runDailyPayouts, 60 * 1000);")),
 ('next payout drifts with the sweep', sw("nextPayoutAt: new Date(bornMs + (newMade + 1) * 86400000),", "nextPayoutAt: new Date(Date.now() + 86400000),")),
 ('last day no longer absorbs the rounding', sw("const part = (k === newMade) ? left : Math.min(left, dailyPayout);", "const part = Math.min(left, dailyPayout);")),
 ('paid before the 24 h mark', lambda t: sw("const dueCount = Math.min(total, elapsedDays) - made;", "const dueCount = Math.min(total, elapsedDays + 1) - made;")(sw("const fDue = Math.min(fTotal, fElapsed) - fMade;", "const fDue = Math.min(fTotal, fElapsed + 1) - fMade;")(t))),
 ('record day number is wrong', sw("(day ${k}/${fTotal})`,\n            amount: part", "(day ${newMade}/${fTotal})`,\n            amount: part")),
]
orig = open(S, encoding='utf8').read(); bad = 0
try:
    for name, fn in M:
        open(S, 'w', encoding='utf8').write(fn(orig))
        r = subprocess.run(['node', 'test-cashback-timing.js'], cwd=H, capture_output=True, text=True, timeout=200)
        caught = r.returncode != 0; good = (not caught) if name.startswith('control') else caught; bad += 0 if good else 1
        print('%-4s %-9s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name), flush=True)
finally:
    open(S, 'w', encoding='utf8').write(orig)
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad); sys.exit(1 if bad else 0)

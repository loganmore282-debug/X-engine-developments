#!/usr/bin/env python3
"""Prove the cashback-every-24-hours tests catch each way it could go wrong in Ship.

Each mutation breaks exactly ONE thing in server.js, the tests are really run, and the
result is judged on the EXIT CODE (a test that crashes prints no FAIL line). The first
entry is a no-op control: it must NOT be caught. Every other mutation must be caught.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRV = os.path.join(HERE, 'server.js')
TESTS = ['test-cashback-crash-recovery.js', 'test-midnight-cashback.js', 'test-weekend.js', 'test-admin-analytics.js', 'test-ug-region.js', 'test-speed.js']

DUE = "function payoutDueAtMs(createdMs, k) { return createdMs + Math.max(1, k) * 86400000; }"
CNT = "function payoutsDueCount(createdMs, now, total) { return Math.min(total, Math.max(0, Math.floor((now - createdMs) / 86400000))); }"
INS = "function payoutInstants(createdMs, total) { return Array.from({ length: total }, (_, i) => payoutDueAtMs(createdMs, i + 1)); }"

MUTATIONS = [
    ("control: nothing changed (must NOT be caught)", DUE, DUE),
    ("the first payment waits for the next midnight again", DUE,
     "function payoutDueAtMs(createdMs, k) { return eatNextMidnight(createdMs) + (Math.max(1, k) - 1) * 86400000; }"),
    ("every payment is a day late", DUE,
     "function payoutDueAtMs(createdMs, k) { return createdMs + (Math.max(1, k) + 1) * 86400000; }"),
    ("every payment is a day early", DUE,
     "function payoutDueAtMs(createdMs, k) { return createdMs + (Math.max(1, k) - 1) * 86400000; }"),
    ("the due count follows midnights again", CNT,
     "function payoutsDueCount(createdMs, now, total) { const first = eatNextMidnight(createdMs); if (now < first) return 0; return Math.min(total, Math.floor((now - first) / 86400000) + 1); }"),
    ("a payment is counted due as soon as its 24 hours begin", CNT,
     "function payoutsDueCount(createdMs, now, total) { return Math.min(total, Math.max(0, Math.ceil((now - createdMs) / 86400000))); }"),
    ("the due count can exceed the cycle", CNT,
     "function payoutsDueCount(createdMs, now, total) { return Math.max(0, Math.floor((now - createdMs) / 86400000)); }"),
    ("the first 24 hours are not waited for", CNT,
     "function payoutsDueCount(createdMs, now, total) { return Math.min(total, Math.max(0, Math.floor((now - createdMs) / 86400000) + 1)); }"),
    ("the admin schedule follows midnights again", INS,
     "function payoutInstants(createdMs, total) { const first = eatNextMidnight(createdMs), out = []; for (let i = 0; i < total; i++) out.push(first + i * 86400000); return out; }"),
    ("settlement pays everything at once", "const newMade = fMade + 1;", "const newMade = fTotal;"),
    ("settlement pays a whole share each time instead of the running total", "const target = Math.round(fExpected * newMade / fTotal);", "const target = fExpected;"),
    ("the last payment is not the exact remainder", "const target = Math.round(fExpected * newMade / fTotal);", "const target = Math.floor(fExpected * newMade / fTotal);"),
    ("the product never closes", "const willComplete = newMade >= fTotal;", "const willComplete = false;"),
    ("every payment shares one token", "const payoutKey = `${doc.id}:${newMade}`;", "const payoutKey = `${doc.id}:${fTotal}`;"),
    ("a crash retry can credit twice (token ignored)",
     "{ creditedPayoutKeys: { $ne: payoutKey }, status: { $ne: 'banned' } },", "{ status: { $ne: 'banned' } },"),
    ("the locked re-check pays when nothing is due", "      if (fDue <= 0) return;", "      if (false) return;"),
    ("a new purchase is aimed at the next midnight",
     "status: 'active', nextPayoutAt: new Date(payoutDueAtMs(Date.now(), 1)), dailyPayout, payoutsTotal: cycle,",
     "status: 'active', nextPayoutAt: new Date(eatNextMidnight(Date.now())), dailyPayout, payoutsTotal: cycle,"),
    ("the admin plan list dates the closing at the next midnight",
     "const at = payoutDueAtMs(created, total);", "const at = eatNextMidnight(created) + (total - 1) * 86400000;"),
]

def run_tests():
    for t in TESTS:
        r = subprocess.run(['node', t], cwd=HERE, capture_output=True, text=True, timeout=240)
        if r.returncode != 0:
            return t
    return None

def main():
    src = open(SRV, encoding='utf8').read()
    base = run_tests()
    if base:
        print('BASELINE FAILS in', base); sys.exit(2)
    bad = []
    try:
        for label, old, new in MUTATIONS:
            if src.count(old) != 1:
                print('ANCHOR NOT UNIQUE (%d): %s' % (src.count(old), label)); bad.append(label); continue
            open(SRV, 'w', encoding='utf8').write(src.replace(old, new))
            caught = run_tests()
            control = label.startswith('control')
            good = (caught is None) if control else (caught is not None)
            print(('ok   ' if good else 'BAD  ') + label + ('' if caught is None else '   <- ' + caught))
            if not good: bad.append(label)
    finally:
        open(SRV, 'w', encoding='utf8').write(src)
    if bad:
        print('\nNOT CAUGHT / WRONG:', *bad, sep='\n  '); sys.exit(1)
    print('\nALL GOOD: the control passes and every one of the %d mutations is caught.' % (len(MUTATIONS) - 1))

main()

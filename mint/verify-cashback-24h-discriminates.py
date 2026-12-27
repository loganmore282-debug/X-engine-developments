#!/usr/bin/env python3
"""Prove the cashback-every-24-hours tests catch each way it could go wrong.

Each mutation breaks exactly ONE thing in server.js, the tests are really run, and the
result is judged on the EXIT CODE (a test that crashes prints no FAIL line). The first
entry is a no-op control: it must NOT be caught. Every other mutation must be caught.
"""
import os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRV = os.path.join(HERE, 'server.js')
TESTS = ['test-cashback-crash-recovery.js', 'test-cashback-24h.js', 'test-admin-analytics.js', 'test-speed.js']

def swap(old, new):
    return (old, new)

MUTATIONS = [
    ("control: nothing changed (must NOT be caught)", "const _creditingPayouts = new Set();", "const _creditingPayouts = new Set();"),
    ("the first instalment waits for the next midnight again",
     "function payoutDueAtMs(createdMs, k) { return createdMs + Math.max(1, k) * 86400000; }",
     "function payoutDueAtMs(createdMs, k) { return eatNextMidnight(createdMs) + (Math.max(1, k) - 1) * 86400000; }"),
    ("every instalment is a day late",
     "function payoutDueAtMs(createdMs, k) { return createdMs + Math.max(1, k) * 86400000; }",
     "function payoutDueAtMs(createdMs, k) { return createdMs + (Math.max(1, k) + 1) * 86400000; }"),
    ("every instalment is a day early",
     "function payoutDueAtMs(createdMs, k) { return createdMs + Math.max(1, k) * 86400000; }",
     "function payoutDueAtMs(createdMs, k) { return createdMs + (Math.max(1, k) - 1) * 86400000; }"),
    ("it pays everything at maturity again (one lump sum)",
     "const newMade = fMade + 1;                    // one instalment per pass",
     "const newMade = fTotal;                       // one instalment per pass"),
    ("the quick check pays before the instalment is due",
     "  if (Date.now() < dueAt) {",
     "  if (false) {"),
    ("the locked re-check pays before the instalment is due",
     "if (fMade >= fTotal || Date.now() < payoutDueAtMs(tsMillis(f.createdAt) || Date.now(), fMade + 1)) return;",
     "if (fMade >= fTotal) return;"),
    ("each instalment pays the whole remainder",
     "const amount = Math.max(0, Math.round((cashbackTarget(fExpected, fTotal, newMade) - fPaidOut) * 100) / 100);",
     "const amount = Math.max(0, Math.round((fExpected - fPaidOut) * 100) / 100);"),
    ("the product closes after the first instalment",
     "const willComplete = newMade >= fTotal;",
     "const willComplete = true;"),
    ("the product never closes",
     "const willComplete = newMade >= fTotal;",
     "const willComplete = false;"),
    ("the last instalment pays one shilling short",
     "function cashbackTarget(expected, total, k) { return k >= total ? expected : Math.round(expected * k / total); }",
     "function cashbackTarget(expected, total, k) { return k >= total ? expected - 1 : Math.round(expected * k / total); }"),
    ("instalments are not whole shillings",
     "function cashbackTarget(expected, total, k) { return k >= total ? expected : Math.round(expected * k / total); }",
     "function cashbackTarget(expected, total, k) { return k >= total ? expected : expected * k / total; }"),
    ("every instalment shares one token (the second is never paid)",
     "const payoutKey = `${doc.id}:${newMade}`;",
     "const payoutKey = `${doc.id}:${fTotal}`;"),
    ("a crash retry can credit an instalment twice (token ignored)",
     "{ creditedPayoutKeys: { $ne: payoutKey }, status: { $ne: 'banned' } },",
     "{ status: { $ne: 'banned' } },"),
    ("the next instalment is not aimed after a payment",
     "nextPayoutAt: willComplete || !createdMs ? null : new Date(payoutDueAtMs(createdMs, newMade + 1)),",
     "nextPayoutAt: null,"),
    ("a new purchase is aimed at its closing time",
     "status: 'active', nextPayoutAt: new Date(payoutDueAtMs(Date.now(), 1)), dailyPayout, payoutsTotal: cycle,",
     "status: 'active', nextPayoutAt: new Date(investmentMaturityMs(Date.now(), cycle)), dailyPayout, payoutsTotal: cycle,"),
    ("a given product is aimed at its closing time",
     "status: 'active', nextPayoutAt: new Date(payoutDueAtMs(Date.now(), 1)), dailyPayout: Math.round",
     "status: 'active', nextPayoutAt: new Date(investmentMaturityMs(Date.now(), cycle)), dailyPayout: Math.round"),
    ("running products are left on the maturity schedule after the update",
     "await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }); n++;\n  }\n  await marker.set",
     "await d.ref.update({ nextPayoutAt: new Date(investmentMaturityMs(createdMs, total)) }); n++;\n  }\n  await marker.set"),
    ("the move forgets which instalment a product is on",
     "await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, made + 1)) }); n++;\n  }\n  await marker.set",
     "await d.ref.update({ nextPayoutAt: new Date(payoutDueAtMs(createdMs, 1)) }); n++;\n  }\n  await marker.set"),
    ("the move runs on every start",
     "if ((await marker.get()).exists) return 0;\n  const snap = await db.collection('investments').where('status', '==', 'active').limit(20000).get();",
     "const snap = await db.collection('investments').where('status', '==', 'active').limit(20000).get();"),
    ("the move is no longer started at boot",
     "migratePayoutsTo24hOnce().then(",
     "(async () => 0)().then("),
    ("the admin schedule shows everything on the closing day again",
     "  const scheduled = last >= first ? target(last) - target(first - 1) : 0;",
     "  const scheduled = (t[total - 1] >= start && t[total - 1] < end) ? expected : 0;"),
    ("the admin arrears forget the instalments already due",
     "  const overdue = inv.status === 'active' && due > made ? Math.max(0, target(due) - paid) : 0;",
     "  const overdue = inv.status === 'active' && t[total - 1] <= now ? Math.max(0, expected - paid) : 0;"),
    ("the admin schedule counts every instalment as a closing",
     "return { scheduled, unpaid, overdue, matures: maturity >= start && maturity < end };",
     "return { scheduled, unpaid, overdue, matures: last >= first };"),
]

def run_tests():
    env = dict(os.environ)
    for t in TESTS:
        r = subprocess.run(['node', t], cwd=HERE, capture_output=True, text=True, timeout=240, env=env)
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

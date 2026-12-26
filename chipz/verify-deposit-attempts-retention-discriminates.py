#!/usr/bin/env python3
"""Re-break the depositAttempts throttle + 14-day retention, one way at a time.

Judged on the EXIT CODE, never on FAIL-line counts. Opens with a deliberate
NO-OP asserted MISSED: if the control is ever CAUGHT, every other CAUGHT means
nothing.
"""
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SERVER = HERE / 'server.js'
DB = HERE / 'db.js'

MUTATIONS = [
    ('CONTROL: a declared-and-unused constant (must be MISSED)', SERVER,
     'const _depRejectSeen = new Map();',
     'const _depRejectSeen = new Map();\nconst _unusedControl = 0;',
     False),
    ('the throttle is removed, so one member can write ~86,000 rows/day', SERVER,
     "  if (_last !== undefined && _now - _last < DEP_REJECT_THROTTLE_MS) return;\n",
     "",
     True),
    ('the throttle ignores the reason, so a different refusal is swallowed', SERVER,
     "+ '|' + String(reason || '').slice(0, 200);",
     ";",
     True),
    ('the throttle ignores the route, so manual refusals are swallowed after a marzpay one', SERVER,
     "String(userId || '') + '|' + route + '|'",
     "String(userId || '') + '|'",
     True),
    ('the throttle window never expires (comparison flipped)', SERVER,
     "_now - _last < DEP_REJECT_THROTTLE_MS) return;",
     "_now - _last >= 0) return;",
     True),
    ('the throttle map is no longer capped', SERVER,
     "  if (_depRejectSeen.size >= DEP_REJECT_MAP_MAX) _depRejectSeen.clear();\n",
     "",
     True),
    ('the sweeper stops dropping stale throttle keys', SERVER,
     "    dropStale(_depRejectSeen, DEP_REJECT_THROTTLE_MS);\n",
     "",
     True),
    ('the purge is never scheduled, so rows still grow forever', SERVER,
     "    setInterval(purgeOldDepositAttempts, 60 * 60 * 1000);\n",
     "",
     True),
    ('the purge deletes NEWER-than-cutoff rows instead of older ones', SERVER,
     ".where('createdAt', '<', cutoff).limit(400)",
     ".where('createdAt', '>', cutoff).limit(400)",
     True),
    ('retention is 14 YEARS, not days', SERVER,
     "const DEP_ATTEMPT_RETENTION_DAYS = 14;",
     "const DEP_ATTEMPT_RETENTION_DAYS = 5110;",
     True),
    ('the purge deletes everything in one unbounded pass (batch limit removed)', SERVER,
     ".limit(400).get();\n      if (!snap.docs.length) break;",
     ".get();\n      if (!snap.docs.length) break;",
     True),
    ('a purge failure is no longer swallowed', SERVER,
     "  } catch (e) { console.error('purgeOldDepositAttempts error:', e.message); return 0; }",
     "  } finally {} ",
     True),
    ('the createdAt index is dropped', DB,
     "    ['depositAttempts', { createdAt: -1 }],\n",
     "",
     True),
    ('the misleading comment is reintroduced (live function named as deleted)', SERVER,
     "`banUserAutomatically()`, `recordDepositAttempt()`,",
     "`banUserAutomatically()`, `recordDepositRejection()`,",
     True),
    ('the overclaiming comment is reintroduced', SERVER,
     "// wrong-country gateway, a below-minimum amount) previously",
     "// a disabled gateway, a banned account, a below-minimum amount) previously",
     True),
]


def run():
    worst = 0
    for f in ('test-deposit-attempts-retention.js', 'test-deposit-attempts.js'):
        r = subprocess.run(['node', f], cwd=HERE, capture_output=True, text=True)
        worst = worst or r.returncode
    return worst


def main():
    if run() != 0:
        print('REFUSING TO RUN: the harnesses are not green at HEAD')
        return 1
    fails = 0
    for label, target, old, new, expect in MUTATIONS:
        text = target.read_text()
        hits = text.count(old)
        if hits != 1:
            print('ABORT  anchor matches %d times (need exactly 1): %s' % (hits, label))
            return 1
        target.write_text(text.replace(old, new, 1))
        try:
            code = run()
        finally:
            target.write_text(text)
        caught = code != 0
        ok = caught == expect
        if not ok:
            fails += 1
        print('%-7s %s%s' % ('CAUGHT' if caught else 'MISSED', label,
                             '' if ok else '   <-- WRONG, wanted %s' % ('CAUGHT' if expect else 'MISSED')))
    print()
    print('%d mutation(s) behaved wrongly' % fails if fails
          else 'all %d mutations behaved as intended' % len(MUTATIONS))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(main())

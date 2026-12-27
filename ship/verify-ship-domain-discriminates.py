#!/usr/bin/env python3
"""Does test-wildcard.js notice when deploy/set-domain.sh stops saving PUBLIC_URL (the address BankPay calls back), saves it without the /k7x2 prefix the API answers under,
or saves it only AFTER the server was reloaded? Each mutation breaks the script, the test must FAIL; the first changes nothing (control, must PASS). The script is restored after."""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__)); F = os.path.join(ROOT, 'deploy/set-domain.sh')
def sh(*a): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=120)
LINE = '  SHIP_SECRET_VALUE="https://$APP/k7x2" node "$SHIP/deploy/set-secret.js" PUBLIC_URL >/dev/null\n'
RELOAD = '  (cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --only ship-server --update-env 2>&1 | tail -1)\n'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:60]
        return t.replace(old, new)
    return f
MUT = [
 ('control (no change)', lambda t: t),
 ('PUBLIC_URL is never saved', swap(LINE, '')),
 ('PUBLIC_URL has no /k7x2 prefix', swap('"https://$APP/k7x2" node', '"https://$APP" node')),
 ('PUBLIC_URL is saved after the reload', swap(LINE + RELOAD, RELOAD + LINE)),
 ('PUBLIC_URL is the admin address', swap('"https://$APP/k7x2" node', '"https://$ADMIN/k7x2" node')),
]
orig = open(F).read(); res = []
try:
    for name, fn in MUT:
        open(F, 'w').write(fn(orig)); r = sh('node', 'test-wildcard.js')
        res.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT'))
finally:
    open(F, 'w').write(orig)
bad = 0
for name, st in res:
    good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT'); bad += 0 if good else 1
    print('%-4s %-8s %s' % ('ok' if good else 'BAD', st, name))
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
sys.exit(1 if bad else 0)

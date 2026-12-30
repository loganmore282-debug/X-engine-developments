#!/usr/bin/env python3
"""Does test-settings-defaults.js notice when the admin "Rates & limits" form can show numbers the server does not use?
Control (no change) must PASS (not be caught); every mutation must be CAUGHT.   Run: python3 verify-settings-defaults-discriminates.py  (NODE_PATH = npm root -g)"""
import os, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(H, 'server.js'); A = os.path.join(H, 'admin.html')
def sw(old, new):
    def f(t):
        assert t.count(old) == 1, (t.count(old), old[:70]); return t.replace(old, new)
    return f
M = [
 ('control (no change)', S, lambda t: t),
 ('server: defaults not returned', S, sw("return res.json({ status: 'success', settings: snap.exists ? snap.data() : {}, defaults });", "return res.json({ status: 'success', settings: snap.exists ? snap.data() : {} });")),
 ('server: wrong welcome bonus in defaults', S, sw("welcomeBonus: WELCOME_BONUS, checkinBonus: CHECKIN_BONUS, liquidityFee: LIQUIDITY_FEE,\n      commL1", "welcomeBonus: 7000, checkinBonus: CHECKIN_BONUS, liquidityFee: LIQUIDITY_FEE,\n      commL1")),
 ('server: the real default min deposit drifts from the panel', S, sw("const MIN_DEPOSIT      = 25000;", "const MIN_DEPOSIT      = 30000;")),
 ('panel: ignores the server defaults', A, sw("(dflt[k]!=null? dflt[k] : (d!=null?d:''))", "(d!=null?d:'')")),
 ('panel: min deposit guess 30000 again', A, sw("v('minDeposit',25000)", "v('minDeposit',30000)")),
 ('panel: welcome bonus guess 7000 again', A, sw("v('welcomeBonus',5000)", "v('welcomeBonus',7000)")),
 ('panel: L1 guess 35% again', A, sw("v('commL1',0.30)", "v('commL1',0.35)")),
 ('panel: L2 guess 2% again', A, sw("v('commL2',0.03)", "v('commL2',0.02)")),
]
def run():
    r = subprocess.run(['node', 'test-settings-defaults.js'], cwd=H, capture_output=True, text=True, timeout=200)
    return r.returncode
orig = {p: open(p, encoding='utf8').read() for p in (S, A)}; bad = 0
try:
    for name, path, fn in M:
        open(path, 'w', encoding='utf8').write(fn(orig[path]))
        caught = run() != 0; good = (not caught) if name.startswith('control') else caught
        bad += 0 if good else 1
        print('%-4s %-9s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name), flush=True)
        open(path, 'w', encoding='utf8').write(orig[path])
finally:
    for p, t in orig.items(): open(p, 'w', encoding='utf8').write(t)
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad); sys.exit(1 if bad else 0)

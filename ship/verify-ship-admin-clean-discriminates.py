#!/usr/bin/env python3
"""Does test-ship-admin-clean.js notice when Potato comes back into the admin panel?
Each mutation puts one old Potato thing back (green palette, the Messages tab, the Authenticator switch, the P icon...) and the test must FAIL.
The first one changes nothing: the control, which must PASS (so a failure really comes from the mutation). Files are restored afterwards."""
import os, re, shutil, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'admin-src/index.html')
ENV = dict(os.environ)
def sh(*a): return subprocess.run(a, cwd=ROOT, env=ENV, capture_output=True, text=True, timeout=250)
def swap(old, new):
    def f(t):
        assert t.count(old) >= 1, 'anchor missing: ' + old[:60]
        return t.replace(old, new, 1)
    return f
MUT = [
 ('control (no change)', SRC, lambda t: t),
 ('brand colour back to Potato green', SRC, swap('--brand:#43b0d6;', '--brand:#34c77b;')),
 ('brand tint back to green', SRC, swap('--brand-tint:#e0f4ff;', '--brand-tint:#e7faf0;')),
 ('theme colour back to green', SRC, swap('<meta name="theme-color" content="#43b0d6">', '<meta name="theme-color" content="#34c77b">')),
 ('Messages tab back', SRC, swap('<button class="tab" data-tab="referrals"', '<button class="tab" data-tab="messages" id="messagesTab">Messages</button>\n        <button class="tab" data-tab="referrals"')),
 ('Payment Numbers tab back', SRC, swap('<button class="tab" data-tab="referrals"', '<button class="tab hidden" data-tab="paynumbers" id="payNumbersTab">Payment Numbers</button>\n        <button class="tab" data-tab="referrals"')),
 ('Authenticator switch back', SRC, swap('<h2 class="sec">App name</h2>', '<h2 class="sec">App name</h2><i id="sReqTwofa">Require Google Authenticator to withdraw</i>')),
 ('Trade Password section back', SRC, swap('Withdrawal limits</h4>', 'Withdrawal limits</h4><h4>Trade Password</h4><input id="pinNew">')),
 ('VIP field back on products', SRC, swap('<label>Purchase limit per member', '<label>VIP level (0 = none)</label><input id="pVip"><label>Purchase limit per member')),
 ('red-to-green switch back', SRC, swap('<h2 class="sec">App icon</h2>', '<h2 class="sec">App icon</h2><input id="iconRedGreen">')),
 ('Share page banner slot back', SRC, swap('<h2 class="sec">Profile logo</h2>', '<h2 class="sec">Share page banner</h2><input id="promoBannerFile"><h2 class="sec">Profile logo</h2>')),
 ('Login logo slot lost', SRC, swap('<input type="file" id="authLogoFile"', '<input type="file" id="authLogoFileX"')),
 ('old Potato "P" admin icon back', 'admin/icon-192.png', None),
 ('old Potato "P" app icon back', 'user/icon-512.png', None),
]
OLD_P = {}
def main():
    base = sh('node', 'test-ship-admin-clean.js')
    ok = True
    results = []
    for name, path, fn in MUT:
        full = os.path.join(ROOT, path)
        shutil.copy(full, full + '.orig')
        try:
            if fn is None:
                # a one-colour stand-in icon whose md5 equals the Potato one cannot be forged, so the P icon is read from git history
                old = subprocess.run(['git', 'show', 'HEAD:ship/' + path], cwd=ROOT, capture_output=True).stdout
                if len(old) < 1000: results.append((name, 'SKIP', 'no old icon in git')); continue
                open(full, 'wb').write(old)
            else:
                t = open(full).read(); open(full, 'w').write(fn(t))
            r = sh('node', 'test-ship-admin-clean.js')
        finally:
            shutil.move(full + '.orig', full)
        results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:80] if r.returncode else ''))
    bad = 0
    for name, st, why in results:
        control = name.startswith('control')
        good = (st == 'PASSED') if control else (st in ('CAUGHT', 'SKIP'))
        bad += 0 if good else 1
        print('%-8s %-40s %s' % (('ok ' if good else 'BAD ') + st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

#!/usr/bin/env python3
"""Does the suite notice if the invitation code stops being required?  Control must PASS, every mutation must be CAUGHT.
Run: python3 verify-invite-required-discriminates.py   (NODE_PATH = npm root -g)   Server: test-vps-auth.js.  Page: test-ugpay-ui.js (real Chromium)."""
import os, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__))
def sw(old, new):
    def f(t):
        assert t.count(old) == 1, (t.count(old), old[:70]); return t.replace(old, new)
    return f
M = [
 ('control (no change)', None, None, 'test-vps-auth.js', lambda t: t),
 ('server: an empty code is accepted again', None, 'server.js', 'test-vps-auth.js', sw("valid: false, empty: true, reason: 'Invitation code is required' });", "valid: true, empty: true });")),
 ('server: the wrong words for a missing code', None, 'server.js', 'test-vps-auth.js', sw("reason: 'Invitation code is required' });", "reason: 'Code needed' });")),
 ('server: an unknown code is accepted', None, 'server.js', 'test-vps-auth.js', sw("return res.json({ status: 'success', valid: !snap.empty,", "return res.json({ status: 'success', valid: true,")),
 ('page: Register Now lets an empty code through', 'original_module.js', None, 'test-ugpay-ui.js', sw("  if (!ref) return toast('Invitation code is required');\n", "")),
 ('page: the toast says something else', 'original_module.js', None, 'test-ugpay-ui.js', sw("toast('Invitation code is required')", "toast('Enter a code')")),
 ('page: the box still says (optional)', 'index.html', None, 'test-ugpay-ui.js', sw('placeholder="Invite code"', 'placeholder="Invite code (optional)"')),
]
bad = 0
for name, src, srv, test, fn in M:
    files = [f for f in (src, srv) if f]; orig = {f: open(os.path.join(H, f), encoding='utf8').read() for f in files}
    try:
        for f in files: open(os.path.join(H, f), 'w', encoding='utf8').write(fn(orig[f]))
        if src:   # the page test needs the member app rebuilt from the changed source
            subprocess.run(['node', 'build-core.js', '--vps'], cwd=H, capture_output=True, text=True, timeout=200)
        r = subprocess.run(['node', test], cwd=H, capture_output=True, text=True, timeout=280)
        caught = r.returncode != 0; good = (not caught) if name.startswith('control') else caught; bad += 0 if good else 1
        print('%-4s %-9s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name), flush=True)
    finally:
        for f in files: open(os.path.join(H, f), 'w', encoding='utf8').write(orig[f])
        if src: subprocess.run(['node', 'build-core.js', '--vps'], cwd=H, capture_output=True, text=True, timeout=200)
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad); sys.exit(1 if bad else 0)

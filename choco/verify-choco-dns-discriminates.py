#!/usr/bin/env python3
"""Does test-deploy-scripts.js notice if the Hostinger record maker goes wrong?  Control must PASS, every mutation must be CAUGHT.
Run: python3 verify-choco-dns-discriminates.py   (NODE_PATH = npm root -g)"""
import os, subprocess, sys
H = os.path.dirname(os.path.abspath(__file__))
def sw(old, new):
    def f(t):
        assert t.count(old) == 1, (t.count(old), old[:70]); return t.replace(old, new)
    return f
D, S = 'deploy/hostinger-dns.js', 'deploy/set-domain.sh'
M = [
 ('control (no change)', D, lambda t: t),
 ('a name with a star or dots is accepted', D, sw("/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(name || '')", "true")),
 ('any text is accepted as the address', D, sw("|| !/^\\d{1,3}(\\.\\d{1,3}){3}$/.test(ip || '')) die('usage: a <domain> <name> <ip>');", "|| false) die('usage: a <domain> <name> <ip>');")),
 ('the record is written with another type', D, sw("await put(a, name, 'A', 300, [ip]);", "await put(a, name, 'CNAME', 300, [ip]);")),
 ('the record is written to another name', D, sw("await put(a, name, 'A', 300, [ip]);", "await put(a, 'www', 'A', 300, [ip]);")),
 ('the record does not replace the old one', D, sw("overwrite: true, zone", "overwrite: false, zone")),
 ('set-domain no longer makes the admin record', S, sw("for L in api app $ADMIN_LABEL; do", "for L in api app; do")),
 ('set-domain points the records at the wrong address', S, sw('"$L" "$MYIP"', '"$L" "127.0.0.1"')),
]
bad = 0
for name, f, fn in M:
    p = os.path.join(H, f); orig = open(p, encoding='utf8').read()
    try:
        open(p, 'w', encoding='utf8').write(fn(orig))
        r = subprocess.run(['node', 'test-deploy-scripts.js'], cwd=H, capture_output=True, text=True, timeout=120)
        caught = r.returncode != 0; good = (not caught) if name.startswith('control') else caught; bad += 0 if good else 1
        print('%-4s %-9s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name), flush=True)
    finally: open(p, 'w', encoding='utf8').write(orig)
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad); sys.exit(1 if bad else 0)

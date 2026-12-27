#!/usr/bin/env python3
"""Does test-wildcard.js notice when the domain set-up stops being ONE domain without subdomains, the invite link changes shape, or the BankPay callback address is lost?
Covers deploy/set-domain.sh (PUBLIC_URL + SHARE_DOMAIN saved before the reload, only the @ and www records, www as the second address, no admin host), deploy/make-nginx.js
(/ref=CODE serves the app) and user-src/original_module.js (the link https://www.<domain>/?ref=CODE, the code read from /ref=CODE).
Each mutation breaks one thing, the test must FAIL; the first changes nothing (control, must PASS). Every file is restored afterwards."""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=120)
SD, NG, CL = 'deploy/set-domain.sh', 'deploy/make-nginx.js', 'user-src/original_module.js'
PU = '  SHIP_SECRET_VALUE="https://$DOM/k7x2" node "$SHIP/deploy/set-secret.js" PUBLIC_URL >/dev/null\n'
SDM = '  SHIP_SECRET_VALUE="$DOM" node "$SHIP/deploy/set-secret.js" SHARE_DOMAIN >/dev/null\n'
RELOAD = '  (cd "$SHIP/deploy" && pm2 reload ecosystem.config.js --only ship-server --update-env 2>&1 | tail -1)\n'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
MUT = [
 ('control (no change)', SD, lambda t: t),
 ('PUBLIC_URL is never saved', SD, swap(PU, '')),
 ('PUBLIC_URL has no /k7x2 prefix', SD, swap('"https://$DOM/k7x2" node', '"https://$DOM" node')),
 ('PUBLIC_URL is saved after the reload', SD, swap(PU + RELOAD, RELOAD + PU)),
 ('SHARE_DOMAIN is never saved (invite links stay on the open address)', SD, swap(SDM, '')),
 ('SHARE_DOMAIN is saved after the reload', SD, lambda t: swap(RELOAD, RELOAD + SDM)(swap(SDM, '')(t))),
 ('www is not the second address of the site', SD, swap('printf \'%s\' "$WWW" > "$ALSO_FILE"', 'printf \'%s\' "" > "$ALSO_FILE"')),
 ('an old admin host file is kept (two hosts again)', SD, swap('; rm -f "$ADMIN_HOST_FILE"   #', '   #')),
 ('the DNS records are app and admin subdomains again', SD, swap('WWW="www.$DOM"', 'WWW="app.$DOM"')),
 ('nginx does not serve <domain>/ref=CODE', NG, swap("    location ^~ /ref= { rewrite ^ /index.html break; }\n", '')),
 ('the link is a random subdomain again', CL, swap("return 'https://www.' + d;", "return 'https://' + Math.random().toString(36).slice(2, 6) + '.' + d;")),
 ('the link has no www', CL, swap("return 'https://www.' + d;", "return 'https://' + d;")),
 ('the link is the old #/inviteRegister form', CL, swap("${shareOrigin()}/?ref=${encodeURIComponent(String(code).toUpperCase())}", "${shareOrigin()}/#/inviteRegister?invitecode=${encodeURIComponent(String(code).toUpperCase())}")),
 ('the code is not read from /ref=CODE', CL, swap("/\\/ref(?:Code)?=([^/?#]+)/.exec(location.pathname)", "/\\/refCode=([^/?#]+)/.exec(location.pathname)")),
 ('the code is shown in lower case', CL, swap("encodeURIComponent(String(code).toUpperCase())}` : '';", "encodeURIComponent(String(code).toLowerCase())}` : '';")),
]
origs = {}; res = []
try:
    for name, f, fn in MUT:
        full = os.path.join(ROOT, f)
        if f not in origs: origs[f] = open(full).read()
        try:
            open(full, 'w').write(fn(origs[f])); r = sh('node', 'test-wildcard.js')
            res.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT'))
        finally:
            open(full, 'w').write(origs[f])
finally:
    for f, t in origs.items(): open(os.path.join(ROOT, f), 'w').write(t)
bad = 0
for name, st in res:
    good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT'); bad += 0 if good else 1
    print('%-4s %-8s %s' % ('ok' if good else 'BAD', st, name))
print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
sys.exit(1 if bad else 0)

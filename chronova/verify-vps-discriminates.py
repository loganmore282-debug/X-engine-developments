#!/usr/bin/env python3
"""Do test-vps-db.js, test-vps-nginx.js and test-vps-browser.js notice when the VPS set-up of Chronova is broken?
Covers server.js (refuses to start without a database, signed GitHub webhook, branch check, check-in lock, loopback-only listening, /health, backup signal),
db.js (the VPS engine switch), deploy/make-nginx.js (what is served, the /k7x2 prefix, headers, upload size, scanner wall, rate limits, 405) and the two
--vps builds (the domain lock is off, every address is relative to the secret admin path).
Each mutation breaks ONE thing, the named test must FAIL; the first changes nothing (control, must PASS). Every file is restored afterwards and the VPS builds rebuilt."""
import os, subprocess, sys
ROOT = os.path.dirname(os.path.abspath(__file__))
ENV = dict(os.environ)
def sh(*a, t=240):
    try: return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=ENV)
    except subprocess.TimeoutExpired:
        subprocess.run(['pkill', '-f', 'chronova/(test-vps|server)'], capture_output=True)
        return subprocess.CompletedProcess(a, 124, '', 'timeout')
SV, DB, NG, BC, BA = 'server.js', 'db.js', 'deploy/make-nginx.js', 'build-core.js', 'build-admin.js'
TD, TN, TB = 'test-vps-db.js', 'test-vps-nginx.js', 'test-vps-browser.js'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:80] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
REBUILD_A = ['node', 'build-admin.js', '--vps']; REBUILD_C = ['node', 'build-core.js', '--vps']
# (name, file, change, test to run, rebuild command or None)
MUT = [
 ('control (no change)', SV, lambda t: t, TD, None),
 ('the server starts with no database marker and no MongoDB address', SV, swap("if (!MONGODB_URI && !usesLocalDb()) {", "if (false) {"), TD, None),
 ('the engine switch never sees the VPS database', DB, swap("function usesLocalDb() { return dbEngine.resolve(APP_KEY).engine === 'local'; }", "function usesLocalDb() { return false; }"), TD, None),
 ('any GitHub signature is accepted', SV, swap("function verifyGithubWebhookSignature(rawBody, headerSig) {\n", "function verifyGithubWebhookSignature(rawBody, headerSig) {\n  return true;\n"), TD, None),
 ('a push to any branch redeploys', SV, swap("if (ref !== `refs/heads/${DEPLOY_BRANCH}`)", "if (false)"), TD, None),
 ('the server listens on every address, not only the loopback', SV, swap("const httpServer = BIND_HOST ? app.listen(PORT, BIND_HOST, onListen) : app.listen(PORT, onListen);", "const httpServer = app.listen(PORT, onListen);"), TD, None),
 ('the backup signal does nothing', SV, swap("process.on('SIGUSR2', () => {", "process.on('SIGUSR2', () => { return;"), TD, None),
 ('/health no longer says the database is up', SV, swap("status: dbOk ? 'ok' : 'db_unreachable', db: dbOk }", "status: dbOk ? 'ok' : 'db_unreachable' }"), TN, None),
 ('nginx serves the whole repository, not only vps/', NG, swap("root ${ROOT}/vps;", "root ${ROOT};"), TN, None),
 ('nginx serves the EdgeOne admin build instead of the VPS one', NG, swap("alias ${ROOT}/vps-admin/;", "alias ${ROOT}/admin-dist/;"), TN, None),
 ('the policy blocks the Firebase library (gstatic)', NG, swap("script-src 'self' 'unsafe-inline' https://www.gstatic.com;", "script-src 'self' 'unsafe-inline';"), TN, None),
 ('the policy blocks Google sign-in calls', NG, swap("connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://www.gstatic.com;", "connect-src 'self';"), TN, None),
 ('the /k7x2 prefix is not stripped before the server', NG, swap("rewrite ^/${API}/(.*)$ /$1 break;", ""), TN, None),
 ('uploads are cut off at 1 MB', NG, swap("client_max_body_size 8m;", "client_max_body_size 1m;"), TN, None),
 ('hacking tools are no longer turned away', NG, swap("if ($chronova_bad_ua) { return 444; }", ""), TN, None),
 ('PUT and DELETE are accepted again', NG, swap("if ($request_method !~ ^(GET|HEAD|POST|OPTIONS)$) { return 405; }", ""), TN, None),
 ('admin sign-in attempts are not rate limited', NG, swap("limit_req zone=chronova_admin_login burst=5 nodelay;", ""), TN, None),
 ('the VPS member build keeps the domain lock', BC, swap("guardSrc = guardSrc.replace('if (!hostOk()) {', 'if (false) {');", ""), TB, REBUILD_C),
 ('the VPS member build still talks to the Render server', BC, swap("const VPS_API = '/k7x2';", "const VPS_API = 'https://education-oc44.onrender.com';"), TB, REBUILD_C),
 ('the admin worker is registered at the domain root', BA, swap(".replace(\"register('/sw.js')\", \"register('sw.js')\")", ""), TN, REBUILD_A),
 ('the admin panel still talks to the Render server', BA, swap("start_url: HERE, scope: HERE,", "start_url: '/', scope: '/',"), TN, REBUILD_A),
]
origs = {}; res = []
def restore():
    for f, c in origs.items(): open(os.path.join(ROOT, f), 'w').write(c)
try:
    for name, f, fn, test, rb in MUT:
        full = os.path.join(ROOT, f)
        if f not in origs: origs[f] = open(full).read()
        try:
            open(full, 'w').write(fn(origs[f]))
        except AssertionError as e:
            res.append((name, 'ANCHOR-MISSING ' + str(e))); print('?? ' + name + ' -> ' + str(e)); continue
        if rb: sh(*rb)
        r = sh('node', test)
        open(full, 'w').write(origs[f])
        if rb: sh(*rb)
        failed = r.returncode != 0
        ok = (not failed) if name.startswith('control') else failed
        res.append((name, 'ok' if ok else 'BAD'))
        print(('OK  ' if ok else 'BAD ') + name + '  [' + test + ' ' + ('FAILED' if failed else 'passed') + ']', flush=True)
finally:
    restore(); sh(*REBUILD_C); sh(*REBUILD_A)
bad = [n for n, s in res if s != 'ok']
print('\n%d mutations + control; problems: %d' % (len(res) - 1, len(bad)))
for n in bad: print('  ' + n)
sys.exit(1 if bad else 0)

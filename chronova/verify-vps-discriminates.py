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
LA, SH = 'localauth.js', 'local-auth-shim-src.js'
TD, TN, TB, TA = 'test-vps-db.js', 'test-vps-nginx.js', 'test-vps-browser.js', 'test-vps-auth.js'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:80] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
REBUILD_A = ['node', 'build-admin.js', '--vps']; REBUILD_C = ['node', 'build-core.js', '--vps']
# (name, file, change, test to run, rebuild command or None)
MUT = [
 ('control (no change)', SV, lambda t: t, TD, None),
 ('the server starts with no database marker and no MongoDB address (both guards removed: the early one and the one at start-up)', SV, lambda t: swap("if (!LOCAL_AUTH && !process.env.MONGODB_URI) {", "if (false) {")(swap("if (!MONGODB_URI && !usesLocalDb()) {", "if (false) {")(t)), TD, None),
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
 # ── Chronova's own sign-in (localauth.js, the /local routes, the app's shim) ──
 ('an expired session is still accepted', LA, swap("if (!s || !s.uid || !(s.expiresAt > now())) {", "if (!s || !s.uid) {"), TA, None),
 ('any password signs a member in', LA, swap("if (!(await checkHash(password, acc.hash))) { failed(phone); return bad; }", "if (false) { failed(phone); return bad; }"), TA, None),
 ('repeated wrong passwords never lock the phone', LA, swap("if (locked(phone)) return {", "if (false) return {"), TA, None),
 ('an unknown phone gets a different message than a wrong password', LA, swap("await checkHash(password, await dummyHash()); failed(phone); return bad;", "return { error: 'no_account', message: 'No account with this phone' };"), TA, None),
 ('a password change leaves the other sessions open', LA, swap("changedAt: now() }, { merge: true });\n      await dropSessions(uid, keepToken);", "changedAt: now() }, { merge: true });"), TA, None),
 ('the owner\'s reset leaves the member\'s sessions open', LA, swap("      await dropSessions(uid);\n      fails.clear();", "      fails.clear();"), TA, None),
 ('a deleted member keeps a sign-in record', LA, swap("async deleteAccount(uid) { try { await accounts().doc(uid).delete(); } catch (_) {} await dropSessions(uid); },", "async deleteAccount(uid) { await dropSessions(uid); },"), TA, None),
 ('an old-style member can be signed up again under their phone', LA, swap("if ((await findAccount(phone)) || (await findMemberDoc(phone)))", "if (await findAccount(phone))"), TA, None),
 ('simultaneous sign-ups for one phone make several accounts', LA, swap("if (dup.size > 1) {", "if (false) {"), TA, None),
 ('the first Firebase sign-in is not remembered (Firebase asked every time)', LA, swap("await accounts().doc(fbUid).set({ phone, hash: await hashPassword(password), source: 'firebase-import', createdAt: now() });", ""), TA, None),
 ('a moved-over member gets a new user id (their money is lost to them)', LA, swap("return { uid: fbUid, token: await newSession(fbUid), imported: true };", "const nu = crypto.randomBytes(14).toString('hex'); return { uid: nu, token: await newSession(nu), imported: true };"), TA, None),
 ('the server does not use the session tokens', SV, swap("if (LOCAL_AUTH) return await localAuth.verify(header.slice(7));", ""), TA, None),
 ('the owner\'s reset sets some other password', SV, swap("await localAuth.setPassword(userId, newPassword);", "await localAuth.setPassword(userId, 'x'.repeat(6));"), TA, None),
 ('a stored session is not read after a reload', SH, swap("  const s = __read();\n  if (s && !__cur) __cur = __mk(s);", "  const s = null;\n  if (s && !__cur) __cur = __mk(s);"), TB, REBUILD_C),
 ('the password change sends no current password', SH, swap("{ current: __lastPass, password: next }", "{ current: '', password: next }"), TB, REBUILD_C),
 ('sign-up calls the sign-in route', SH, swap("const r = await __post('/auth/register', { phone: __phoneOf(email), password });", "const r = await __post('/auth/login', { phone: __phoneOf(email), password });"), TB, REBUILD_C),
 ('the VPS app is built without the sign-in shim', BC, swap("source = fs.readFileSync(path.join(ROOT, 'local-auth-shim-src.js'), 'utf8') + '\\n' + t;", "source = t;"), TB, REBUILD_C),
 ('the VPS panel keeps its old push project', BA, swap('  projectId: "chnpetrol",', '  projectId: "chronovaplatform",'), TB, REBUILD_A),
 ('the VPS member build keeps the domain lock', BC, swap("guardSrc = guardSrc.replace('if (!hostOk()) {', 'if (false) {');", ""), TB, REBUILD_C),
 ('the VPS member build still talks to the Render server', BC, swap("const VPS_API = '/k7x2';", "const VPS_API = 'https://education-oc44.onrender.com';"), TB, REBUILD_C),
 ('the admin worker is registered at the domain root', BA, swap(".replace(\"register('/sw.js')\", \"register('sw.js')\")", ""), TN, REBUILD_A),
 ('the admin panel still talks to the Render server', BA, swap("start_url: HERE, scope: HERE,", "start_url: '/', scope: '/',"), TN, REBUILD_A),
]
if '--check-anchors' in sys.argv:
    bad = 0
    for name, f, fn, test, rb in MUT:
        try: fn(open(os.path.join(ROOT, f)).read())
        except AssertionError as e: bad += 1; print('ANCHOR PROBLEM', name, '->', e)
    print('anchors checked: %d, problems: %d' % (len(MUT), bad)); sys.exit(1 if bad else 0)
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

#!/usr/bin/env python3
"""Does test-banner-save.js notice when saving a banner picture can break again?
Each mutation breaks server.js in one way, runs the test, and restores the file.  The control (no change) must PASS the test (not be
caught); every real mutation must be CAUGHT (the test exits non-zero).
Run from this folder:  python3 verify-banner-save-discriminates.py   (needs NODE_PATH to reach `npm root -g`)"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); S = os.path.join(HERE, 'server.js'); T = 'test-banner-save.js'
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
BIG = "const BIG_BODY_PATHS = new Set(['/admin/products/save', '/admin/settings/update', '/admin/banners/set']);"
MUT = [
 ('control (no change)', lambda t: t),
 ('the banner route is left out of the big-body list (the original bug)', swap(BIG, "const BIG_BODY_PATHS = new Set(['/admin/products/save', '/admin/settings/update']);")),
 ('the other pictures routes lose the big limit (products)', swap(BIG, "const BIG_BODY_PATHS = new Set(['/admin/settings/update', '/admin/banners/set']);")),
 ('the settings route loses the big limit (announcement picture)', swap(BIG, "const BIG_BODY_PATHS = new Set(['/admin/products/save', '/admin/banners/set']);")),
 ('every admin route gets the big limit (no small limit left)', swap("app.use((req, res, next) => BIG_BODY_PATHS.has(req.path) ? bigJson(req, res, next) : next());", "app.use((req, res, next) => (BIG_BODY_PATHS.has(req.path) || req.path.startsWith('/admin/')) ? bigJson(req, res, next) : next());")),
 ('the big limit is only 64 kB', swap("const bigJson = express.json({ limit: '8mb' });", "const bigJson = express.json({ limit: '64kb' });")),
 ('the big limit is only 1 MB (a 1500 kB picture is refused)', swap("const bigJson = express.json({ limit: '8mb' });", "const bigJson = express.json({ limit: '1mb' });")),
 ('a too-big request is answered "Something went wrong" again', swap("if (err && err.type === 'entity.too.large') return res.status(413)", "if (false) return res.status(413)")),
 ('a too-big request is answered with the wrong status', swap("if (err && err.type === 'entity.too.large') return res.status(413)", "if (err && err.type === 'entity.too.large') return res.status(500)")),
 ('a damaged request is answered "Something went wrong" again', swap("if (err && err.type === 'entity.parse.failed') return res.status(400)", "if (false) return res.status(400)")),
 ('the banner is not stored (save says success but nothing is kept)', swap("if (url) await db.collection('banners').doc(key).set({ url, updatedAt: FieldValue.serverTimestamp() });", "if (url) await Promise.resolve();")),
 ('clearing a slot does nothing', swap("else     await db.collection('banners').doc(key).delete();", "else     await Promise.resolve();")),
 ('a saved banner is not shown to the app (the cache is kept)', swap("    _bannersCache = null; _bannersCacheTs = 0;\n    logAdminAction(req, 'banner_set'", "    logAdminAction(req, 'banner_set'")),
 ('staff may change banners', swap("app.post('/admin/banners/set', async (req, res) => {\n  if (!verifyOwner(req))", "app.post('/admin/banners/set', async (req, res) => {\n  if (!verifyAdmin(req))")),
 ('any slot name is accepted', swap("if (!/^banner[A-Za-z]+$/.test(key))", "if (false)")),
]
def run():
    r = subprocess.run(['node', T], cwd=HERE, capture_output=True, text=True, timeout=150)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if '❌' in l or 'SUITE CRASH' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))
def main():
    orig = open(S, encoding='utf8').read(); bad = 0
    try:
        for name, fn in MUT:
            open(S, 'w', encoding='utf8').write(fn(orig))
            code, why = run(); caught = code != 0; control = name.startswith('control')
            good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-70s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:80] if caught else ''))
    finally:
        open(S, 'w', encoding='utf8').write(orig)
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

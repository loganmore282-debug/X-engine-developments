#!/usr/bin/env python3
"""Does test-image-cache.js notice when the picture caching can break again?
Each mutation breaks server.js (or the app's original_module.js) in one way, runs the test, and restores the file.  The control (no change)
must PASS the test (not be caught); every real mutation must be CAUGHT (the test exits non-zero).
(One idea was dropped as a no-op, not as a gap: removing the explicit 304 line changes nothing, because Express answers 304 by itself inside res.send when the ETag matches.)
Run from this folder:  python3 verify-image-cache-discriminates.py   (needs NODE_PATH to reach `npm root -g`)"""
import os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); T = 'test-image-cache.js'
FILES = {'s': os.path.join(HERE, 'server.js'), 'm': os.path.join(HERE, 'original_module.js')}
def swap(old, new, cnt=1):
    def f(t):
        assert t.count(old) == cnt, 'anchor count %d (wanted %d): %s' % (t.count(old), cnt, old[:70])
        return t.replace(old, new)
    return f
IMGROUTE = "app.get('/img/:kind/:id', async (req, res) => {"
MUT = [
 ('s', 'control (no change)', lambda t: t),
 ('s', 'control (no change), in the real browser', lambda t: t, 'test-vps-browser.js'),
 # ── the replies carry addresses only when asked
 ('s', 'pictures are never turned into addresses (old behaviour)', swap("  if (!/^data:image\\//i.test(src)) return src;          // already an ordinary web address: leave it alone\n  return '/img/'", "  return src;\n  return '/img/'")),
 ('s', '/products ignores ?img=url', swap("    if (wantsImgUrls(req)) products = products.map(", "    if (false) products = products.map(")),
 ('s', '/settings/public banners ignore ?img=url', swap("const R = (kind, id, src) => asUrls ? imgRef(kind, id, src) : (src || '');", "const R = (kind, id, src) => (kind === 'banner' ? (src || '') : asUrls ? imgRef(kind, id, src) : (src || ''));")),
 ('s', '/settings/public announcement picture ignores ?img=url', swap("R('setting', 'announcementBg', s.announcementBg)", "(s.announcementBg || '')")),
 ('s', 'an app that does NOT ask is given addresses too (old phones would break)', swap("const wantsImgUrls = req => !!(req.query && req.query.img === 'url');", "const wantsImgUrls = req => true;")),
 ('s', 'an app that asks is never given addresses', swap("const wantsImgUrls = req => !!(req.query && req.query.img === 'url');", "const wantsImgUrls = req => false;")),
 ('s', 'a web address is turned into a /img address too', swap("if (!/^data:image\\//i.test(src)) return src;          // already an ordinary web address: leave it alone", "if (false) return src;")),
 # ── the picture route
 ('s', 'the picture is cached for no time (no-store again)', swap("'Cache-Control': 'public, max-age=31536000, immutable',", "'Cache-Control': 'no-store',")),
 ('s', 'the picture is cached for only an hour', swap("max-age=31536000, immutable", "max-age=3600, immutable")),
 ('s', 'the picture is not marked immutable', swap("public, max-age=31536000, immutable", "public, max-age=31536000")),
 ('s', 'the picture has no ETag', swap("    'ETag': '\"' + fp + '\"',\n", "")),
 ('s', 'the address never changes after a new upload (fixed fingerprint)', swap("const fp = crypto.createHash('sha1').update(src).digest('hex').slice(0, 12);", "const fp = 'aaaaaaaaaaaa';")),
 ('s', 'the fingerprint is not recalculated for a changed picture', swap("if (hit && hit.src === src) return hit.fp;", "if (hit) return hit.fp;")),
 ('s', 'the picture route is counted against the per-minute request cap', swap("req.path === '/health' || req.path.startsWith('/img/') ? next()", "req.path === '/health' ? next()")),
 ('s', 'every picture is labelled image/png (an SVG is mislabelled)', swap("    'Content-Type': m[1].toLowerCase(),", "    'Content-Type': 'image/png',")),
 ('s', 'any stored type is served (HTML would be)', swap("if (!m || !IMG_TYPES.has(m[1].toLowerCase())) return", "if (!m) return")),
 ('s', 'the picture is not sandboxed', swap("    'Content-Security-Policy': \"default-src 'none'; sandbox\",\n", "")),
 ('s', 'a stored web address is no longer redirected to', swap("  if (/^https?:\\/\\//i.test(src)) return res.redirect(302, src);\n", "")),
 ('s', 'the route serves any kind of setting, not only the announcement picture', swap("else if (kind === 'setting' && id === 'announcementBg') { src = (await getSettings()).announcementBg || ''; }", "else if (kind === 'setting') { src = (await getSettings())[id] || ''; }")),
 ('s', 'the route serves the wrong product (by position, not id)', swap("const p = await getProductByKeyOrId(id); src = p ? p.image : '';", "const p = (await fetchProducts(true))[0]; src = p ? p.image : '';")),
 # ── the app
 ('m', 'app: /products asked without ?img=url', swap("api('/products?img=url')", "api('/products')")),
 ('m', 'app: /settings/public asked without ?img=url', swap("api('/settings/public?img=url')", "api('/settings/public')")),
 ('m', 'app: banner addresses are not given the server address', swap("[k, imgAbs(v)]", "[k, v]")),
 ('m', 'app: the announcement picture address is not given the server address', swap("r.announcementBg = imgAbs(r.announcementBg);", "")),
 ('m', 'app: product picture addresses are not given the server address', swap("image: imgAbs(p.image)", "image: p.image")),
 ('m', 'app: imgAbs puts nothing in front (address would point at the app host)', swap("startsWith('/img/')) ? SERVER + u : u;", "startsWith('/img/')) ? u : u;")),

 # ── the same in a REAL browser through nginx (test-vps-browser.js): the phone must keep the pictures between visits
 ('s', 'browser: pictures are served with no-store, so the phone downloads them again on every visit', swap("'Cache-Control': 'public, max-age=31536000, immutable',", "'Cache-Control': 'no-store',"), 'test-vps-browser.js'),
 ('s', 'browser: the server ignores ?img=url, so the replies carry the pictures again (large, nothing cached)', swap("const wantsImgUrls = req => !!(req.query && req.query.img === 'url');", "const wantsImgUrls = req => false;"), 'test-vps-browser.js'),
]
def run(test=T):
    r = subprocess.run(['node', test], cwd=HERE, capture_output=True, text=True, timeout=280)
    out = (r.stdout + r.stderr).strip().splitlines()
    fl = [l for l in out if '❌' in l or 'SUITE CRASH' in l]
    return r.returncode, (fl[0].strip() if fl else (out[-1] if out else ''))
def main():
    orig = {k: open(p, encoding='utf8').read() for k, p in FILES.items()}; bad = 0
    try:
        for which, name, fn, *rest in MUT:
            for k, p in FILES.items(): open(p, 'w', encoding='utf8').write(orig[k])
            open(FILES[which], 'w', encoding='utf8').write(fn(orig[which]))
            code, why = run(rest[0] if rest else T); caught = code != 0; control = name.startswith('control')
            good = (not caught) if control else caught
            if not good: bad += 1
            print('%-4s %-9s %-76s %s' % ('ok' if good else 'BAD', 'CAUGHT' if caught else 'PASSED', name, why[:60] if caught else ''), flush=True)
    finally:
        for k, p in FILES.items(): open(p, 'w', encoding='utf8').write(orig[k])
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

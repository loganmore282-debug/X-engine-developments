#!/usr/bin/env python3
"""Does test-ship-about-images.js notice when the About us pictures get trimmed, cropped, gapped or dropped again?
Each mutation breaks one thing in the SOURCE, the panel / app are rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built admin/ and user/ folders)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=280): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t)
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
A, U, M, S = 'admin-src/index.html', 'user-src/index.html', 'user-src/original_module.js', 'server.js'
MUT = [
 ('control (no change)', A, lambda t: t),
 ('About upload goes through the background remover', A, swap("const image=await fileToPagePicture(f);", "const image=await fileToCutoutPng(f, 640);")),
 ('About upload only scales, crops the bottom half when big', A, swap("const w=Math.max(1,Math.round(iw*scale)), h=Math.max(1,Math.round(ih*scale));\n          const c=document.createElement('canvas'); c.width=w; c.height=h;\n          const ctx=c.getContext('2d'); ctx.imageSmoothingQuality='high'; ctx.fillStyle='#fff';", "const w=Math.max(1,Math.round(iw*scale)), h=Math.max(1,Math.round(ih*scale*0.5));\n          const c=document.createElement('canvas'); c.width=w; c.height=h;\n          const ctx=c.getContext('2d'); ctx.imageSmoothingQuality='high'; ctx.fillStyle='#fff';")),
 ('server refuses big About pictures', S, swap("SHIP_ABOUT_SLOTS.includes(slot) ? 7_000_000 : 2_800_000", "SHIP_ABOUT_SLOTS.includes(slot) ? 100_000 : 2_800_000")),
 ('About pictures ride along with the start-up icons', S, swap("const SHIP_ABOUT_SLOTS = ['about1', 'about2', 'about3'];", "const SHIP_ABOUT_SLOTS = ['about1', 'about2', 'about3'];\nSHIP_ICON_SLOTS.push(...SHIP_ABOUT_SLOTS);")),
 ('gap between the pictures', U, swap(".sp-about img{display:block;width:100%;max-width:none;height:auto;margin:0;padding:0;border:0;}", ".sp-about img{display:block;width:100%;max-width:none;height:auto;margin:0 0 8px;padding:0;border:0;}")),
 ('pictures not full width', U, swap(".sp-about img{display:block;width:100%;", ".sp-about img{display:block;width:80%;")),
 ('pictures cut to a fixed height', U, swap("max-width:none;height:auto;margin:0;padding:0;border:0;}", "max-width:none;height:300px;object-fit:cover;margin:0;padding:0;border:0;}")),
 ('page shows only two pictures', M, swap("r.images.filter(Boolean) : [];", "r.images.filter(Boolean).slice(0, 2) : [];")),
]
def main():
    keep = tempfile.mkdtemp()
    for d in ('admin', 'user'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn in MUT:
            full = os.path.join(ROOT, path); orig = open(full).read()
            try:
                open(full, 'w').write(fn(orig))
                b1 = sh('node', 'build-admin.js'); b2 = sh('node', 'build-core.js')
                if b1.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b1.stderr + b2.stderr)[-80:])); continue
                r = sh('node', 'test-ship-about-images.js')
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:90] if r.returncode else ''))
            finally:
                open(full, 'w').write(orig)
    finally:
        for d in ('admin', 'user'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-58s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

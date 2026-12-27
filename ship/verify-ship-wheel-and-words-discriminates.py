#!/usr/bin/env python3
"""Do test-ship-extras-ui.js (the wheel ring lights) and test-ship-auth-words.js (the banner words) notice when the owner's recordings / screenshots are no longer matched?
Each mutation breaks one thing in user-src/index.html, the app is rebuilt, and the matching test must FAIL. Mutation 1 changes nothing (control, must PASS)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
U = 'user-src/index.html'
M = 'user-src/original_module.js'
LIGHTS, WORDS = 'test-ship-extras-ui.js', 'test-ship-auth-words.js'
def sh(*a, t=290): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t)
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
MUT = [
 ('control (no change)', LIGHTS, lambda t: t),
 ('lights: ring does not turn', LIGHTS, swap('.lw-lt{animation:lwTurn 6s linear infinite;}', '.lw-lt{animation:none;}')),
 ('lights: ring turns anti-clockwise', LIGHTS, swap('@keyframes lwTurn{to{transform:rotate(360deg);}}', '@keyframes lwTurn{to{transform:rotate(-360deg);}}')),
 ('lights: ring turns twice as fast', LIGHTS, swap('lwTurn 6s linear infinite', 'lwTurn 3s linear infinite')),
 ('lights: all one colour', LIGHTS, swap('.lw-lt i.e{background:#e3fd00;', '.lw-lt i.e{background:#fefefc;')),
 ('lights: they blink again', LIGHTS, swap('@media (prefers-reduced-motion:reduce){.lw-lt{animation:none;}}', '@keyframes lwBk{50%{opacity:0}}.lw-lt i{animation:lwBk .5s infinite;}')),
 ('words: not capital letters', WORDS, swap('color:#fff;text-transform:uppercase;text-shadow', 'color:#fff;text-shadow')),
 ('words: not bold', WORDS, swap('min-height:48px;margin:0;white-space:pre-line;font:700 19.3px/24px Roboto', 'min-height:48px;margin:0;white-space:pre-line;font:400 19.3px/24px Roboto')),
 ('words: too small', WORDS, swap('min-height:48px;margin:0;white-space:pre-line;font:700 19.3px/24px Roboto', 'min-height:48px;margin:0;white-space:pre-line;font:700 16px/24px Roboto')),
 ('words: the reserved second line collapses', WORDS, swap('display:block;min-height:48px;margin:0;white-space:pre-line;font:700', 'display:block;margin:0;white-space:pre-line;font:700')),
 ('words: Enter no longer makes a second line', WORDS, swap('min-height:48px;margin:0;white-space:pre-line;font:700', 'min-height:48px;margin:0;font:700')),
 ('words: the small-words line comes back', WORDS, swap('<b id="authWordsT"></b></div>', '<b id="authWordsT"></b><span id="authWordsS"></span></div>')),
 ('figures: the old uneven sizes (30, 27, 24, 18) come back', LIGHTS, swap("const fs = Math.max(16, Math.min(33, Math.floor(120 / Math.max(...txts.map(em), 1))));", "const fs = 33;"), M),
 ('figures: the old uneven sizes, per figure', LIGHTS, swap("`<g transform=\"rotate(${i * 36})\"><text y=\"${-288 + fs * 0.36}\" text-anchor=\"middle\" font-size=\"${fs}\"", "`<g transform=\"rotate(${i * 36})\"><text y=\"${-288 + fs * 0.36}\" text-anchor=\"middle\" font-size=\"${txt.length <= 2 ? 33 : txt.length === 3 ? 30 : txt.length === 4 ? 27 : txt.length === 5 ? 24 : 18}\""), M),
 ('figures: all tiny', LIGHTS, swap("Math.min(33, Math.floor(120 /", "Math.min(20, Math.floor(120 /"), M),
 ('figures: too wide for the section (no shrink for long ones)', LIGHTS, swap("Math.floor(120 / Math.max(...txts.map(em), 1))", "Math.floor(1200 / Math.max(...txts.map(em), 1))"), M),
 ('words: too high above the edge', WORDS, swap('bottom:14.3px;z-index:2;text-align:center;color:#fff;text-transform', 'bottom:24px;z-index:2;text-align:center;color:#fff;text-transform')),
]
def main():
    keep = tempfile.mkdtemp(); shutil.copytree(os.path.join(ROOT, 'user'), os.path.join(keep, 'user'))
    origs = {}; results = []
    try:
        for m in MUT:
            name, test, fn = m[:3]; f = m[3] if len(m) > 3 else U   # an optional 4th item: the source file this mutation changes (default user-src/index.html)
            full = os.path.join(ROOT, f)
            if f not in origs: origs[f] = open(full).read()
            try:
                open(full, 'w').write(fn(origs[f]))
                b = sh('node', 'build-core.js')
                if b.returncode: results.append((name, 'BUILD-FAIL', b.stderr[-80:])); continue
                r = sh('node', test)
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', ''))
            finally:
                open(full, 'w').write(origs[f])
    finally:
        shutil.rmtree(os.path.join(ROOT, 'user')); shutil.copytree(os.path.join(keep, 'user'), os.path.join(ROOT, 'user')); shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT'); bad += 0 if good else 1
        print('%-4s %-9s %s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

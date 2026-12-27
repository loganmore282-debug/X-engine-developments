#!/usr/bin/env python3
"""Does test-ship-team-members.js notice when the People cards on Level 1-3 lose the Mine profile picture, hide digits of the number again, stop saying Active / Inactive,
say the wrong one, shrink back to the old one-line row, or the server stops sending the full number and the flag?
Each mutation breaks one thing in the SOURCE, the app and panel are rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built user/ and admin/ folders)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=280): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
U, M, S = 'user-src/index.html', 'user-src/original_module.js', 'server.js'
TEST = 'test-ship-team-members.js'
MUT = [
 ('control (no change)', M, lambda t: t),
 ('the card has no profile picture', M, swap("<div class=\"sp-mc\"><span class=\"sp-av\">${STATE.profileLogo ? `<img src=\"${esc(STATE.profileLogo)}\" alt=\"\" onerror=\"this.style.display='none'\">` : ''}</span>", "<div class=\"sp-mc\"><span class=\"sp-av\"></span>")),
 ('the number is hidden again (client)', M, swap("<b>${esc(m.phone ? (/^0/.test(m.phone) ? m.phone : '0' + m.phone) : '')}</b>", "<b>${esc((m.phone || '').slice(0, 4) + '****' + (m.phone || '').slice(8))}</b>")),
 ('the number is hidden again (server)', S, swap("phone: downlineLocalPhone(v.phone), createdAt", "phone: downlineLocalPhone(v.phone).slice(0, 4) + '****' + downlineLocalPhone(v.phone).slice(8), createdAt")),
 ('everyone is tagged Active', M, swap("${m.active ? 'Active' : 'Inactive'}", "Active")),
 ('everyone is tagged Inactive', M, swap("<em class=\"${m.active ? 'on' : 'off'}\">${m.active ? 'Active' : 'Inactive'}</em>", "<em class=\"off\">Inactive</em>")),
 ('the tag colours are swapped', U, swap(".sp-mc em.on{background:#e1f6e8;color:#16a34a;}", ".sp-mc em.on{background:#eceff3;color:#7b8794;}")),
 ('the server flags everyone active', S, swap("active: invested > 0 });", "active: true });")),
 ('the server flags active by something else (a deposit, not a purchase)', S, swap("active: invested > 0 });", "active: finiteMoney(v.totalDeposited) > 0 });")),
 ('the card shrinks back to the old row', U, swap("box-sizing:border-box;min-height:76px;margin:0 0 10px;padding:12px 14px;", "box-sizing:border-box;min-height:40px;margin:0 0 8px;padding:4px 14px;")),
 ('the picture frame is square, not round', U, swap(".sp-mc .sp-av{flex:0 0 52px;width:52px;height:52px;}", ".sp-mc .sp-av{flex:0 0 52px;width:52px;height:52px;border-radius:6px;}")),
 ('the picture frame is a different size', U, swap(".sp-mc .sp-av{flex:0 0 52px;width:52px;height:52px;}", ".sp-mc .sp-av{flex:0 0 40px;width:40px;height:40px;}")),
 ('the join time is gone', M, swap("<span>Joined ${esc(joinedStamp(m.createdAt))}</span></div><em", "<span></span></div><em")),
]
def main():
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn in MUT:
            full = os.path.join(ROOT, path); orig = open(full).read()
            try:
                open(full, 'w').write(fn(orig))
                b = sh('node', 'build-core.js')
                if b.returncode: results.append((name, 'BUILD-FAIL', b.stderr[-80:])); continue
                r = sh('node', TEST)
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:90] if r.returncode else ''))
            finally:
                open(full, 'w').write(orig)
    finally:
        for d in ('user', 'admin'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-66s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

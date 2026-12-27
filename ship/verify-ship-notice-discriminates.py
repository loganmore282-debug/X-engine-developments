#!/usr/bin/env python3
"""Does test-ship-notice.js notice when the Deposit notice card or the browser's "Please fill out this field." bubble stop behaving like the owner's video / screenshots?
Each mutation breaks one thing in the SOURCE, the app is rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built user/ folder)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=280): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
U, M = 'user-src/index.html', 'user-src/original_module.js'
MUT = [
 ('control (no change)', M, lambda t: t),
 ('login: empty phone goes back to a card', M, swap("  if (shNative('loginPhone')) return;\n", "  if (!$('loginPhone').value.trim()) return notify('Please enter your phone number');\n")),
 ('login: empty password goes back to a card', M, swap("  if (shNative('loginPassword', false)) return;", "  if (!pass) return notify('Please enter your password');")),
 ('register: empty code goes back to a card', M, swap("  if (shNative('regCaptcha')) return;\n", "  if (!capCode) return regError('Please enter the verification code');\n")),
 ('withdraw: empty amount goes back to a card', M, swap("  if (shNative('witAmount')) return;\n", "")),
 ('account: wallet box not pointed at', M, swap("if (!_payNet) { const v = $('payNetV'); if (v) { v.value = ''; v.required = true; try { v.reportValidity(); } catch (_) {} } return; }", "if (!_payNet) return notify('Please select your wallet');")),
 ('account: empty number goes back to a card', M, swap("  if (shNative('payPhone')) return;\n", "")),
 ('change password: empty box goes back to a message', M, swap("  if (shNative('lpOld', false) || shNative('lpNew', false) || shNative('lpNew2', false)) return;", "  if (!oldPass || !newPass || !confirm) return notify('Please fill in all fields.');")),
 ('deposit: empty amount asks for the amount, not the minimum', M, swap("return notify(min ? 'Minimum recharge is ' + fmtUGX(min) : 'Please enter the amount');", "return notify('Please enter the amount');")),
 ('card holds 2.5 s instead of 2.0 s', M, swap("const stay = white ? 2000 : 2500;", "const stay = 2500;")),
 ('every look gets the swinging card', M, swap("const white = !good && !onAuth && kind !== 'dark';", "const white = true;")),
 ('card does not overshoot', U, swap(" 69%{transform:translateY(4.7px) rotate(1.45deg);}", " 69%{transform:translateY(0) rotate(0deg);}")),
 ('card sits 12 px lower', U, swap("position:absolute;top:8px;left:calc(50% - 148px);width:318px;", "position:absolute;top:20px;left:calc(50% - 148px);width:318px;")),
 ('card centred instead of 32 px in', U, swap("left:calc(50% - 148px);width:318px;", "left:calc(50% - 159px);width:318px;")),
 ('fade takes 0.5 s', U, swap("transition:opacity .085s cubic-bezier(.45,0,.55,1),transform .085s linear;", "transition:opacity .5s cubic-bezier(.45,0,.55,1),transform .085s linear;")),
 ('Invest balance card loses its dot', U, swap(".sp-wcard::before{content:'';position:absolute;", ".sp-wcard::before{content:none;position:absolute;")),
 ('ring does not flip or fill in', U, swap("html body .notify-bg.n-white.show .notify-ic{animation:shNoteRing .431s linear both;}", "")),
]
def main():
    keep = tempfile.mkdtemp(); shutil.copytree(os.path.join(ROOT, 'user'), os.path.join(keep, 'user'))
    results = []
    try:
        only = os.environ.get('ONLY')   # e.g. ONLY=fade   runs the control and the mutations whose name contains that word
        for name, path, fn in MUT:
            if only and not name.startswith('control') and only not in name: continue
            full = os.path.join(ROOT, path); orig = open(full).read()
            try:
                open(full, 'w').write(fn(orig))
                b = sh('node', 'build-core.js')
                if b.returncode: results.append((name, 'BUILD-FAIL', b.stderr[-80:])); continue
                r = sh('node', 'test-ship-notice.js')
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:90] if r.returncode else ''))
            finally:
                open(full, 'w').write(orig)
    finally:
        shutil.rmtree(os.path.join(ROOT, 'user')); shutil.copytree(os.path.join(keep, 'user'), os.path.join(ROOT, 'user')); shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-58s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()

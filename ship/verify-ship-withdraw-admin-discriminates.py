#!/usr/bin/env python3
"""Does test-ship-withdraw-admin.js notice when the admin Withdrawals tab goes back to saying "Mark as paid" while BankPay sends the money, the confirm stops naming
BankPay, a refused payout stops showing its reason, the readiness warning disappears, or the server stops reporting whether BankPay is ready?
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
def cut_head(_t):
    from PIL import Image
    p = os.path.join(ROOT, 'user/img/agent.png'); im = Image.open(p).convert('RGBA'); w, h = im.size
    im.crop((0, 40, w, h)).resize((w, h)).save(p)      # the top of the head cut off, as in the file the owner sent
    return _t
S, A = 'server.js', 'admin-src/index.html'
MUT = [
 ('control (no change)', A, lambda t: t),
 ('the button says Mark as paid even while BankPay sends', A, swap("${_witBp.via?'Send via BankPay':'Mark as paid'}", "Mark as paid")),
 ('the button says Send via BankPay even by hand', A, swap("${_witBp.via?'Send via BankPay':'Mark as paid'}", "Send via BankPay")),
 ('the confirm says nothing is sent while BankPay sends', A, swap("const via=!!_witBp.via;", "const via=false;")),
 ('the confirm stops naming the amount', A, swap("'Send UGX '+Number(wr.net||0).toLocaleString('en-US')+' to '", "'Send money to '")),
 ('a refused payout shows only a toast that vanishes', A, swap("if(via) alert((d.message||'The payout was not sent.')", "if(false) alert((d.message||'The payout was not sent.')")),
 ('the dialog forgets to say the withdrawal is still waiting', A, swap("The withdrawal is still waiting. Nothing was sent unless it says so above.", "Done.")),
 ('the readiness warning never shows', A, swap("  if(!_witBp.wanted) return '';", "  return '';")),
 ('the warning ignores an empty payout email', A, swap("if(!_witBp.email) miss.push(", "if(false) miss.push(")),
 ('the warning ignores a missing connection', A, swap("if(!_witBp.connected) miss.push(", "if(false) miss.push(")),
 ('the warning shows even when payouts are by hand', A, swap("  if(!_witBp.wanted) return '';", "  if(false) return '';")),
 ('the header explains By hand while BankPay sends', A, swap("${_witBp.via?'Withdrawals are set to", "${false?'Withdrawals are set to")),
 ('the server stops saying whether BankPay is ready', S, swap("bankpay: { via: payoutViaBankpay(sett), wanted:", "bankpayX: { via: payoutViaBankpay(sett), wanted:")),
 ('the server reports BankPay as ready without an email', S, swap("email: !!String(sett.bankpayPayoutEmail || '').trim() } });", "email: true } });")),
 ('the server reports "wanted" even when payouts are by hand', S, swap("wanted: String(sett.withdrawMethod || 'bankpay') !== 'manual',", "wanted: true,")),
]
def main():
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn in MUT:
            full = os.path.join(ROOT, path); binary = False
            orig = None if binary else open(full).read()
            try:
                if binary: fn(None)
                else: open(full, 'w').write(fn(orig))
                b = sh('node', 'build-core.js'); b2 = sh('node', 'build-admin.js')
                if b.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b.stderr + b2.stderr)[-80:])); continue
                r = sh('node', 'test-ship-withdraw-admin.js')
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', (r.stderr.strip().splitlines() or [''])[-1][:90] if r.returncode else ''))
            finally:
                if not binary: open(full, 'w').write(orig)
                else: shutil.copy2(os.path.join(keep, 'user/img/agent.png'), full)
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

#!/usr/bin/env python3
"""Do test-ship-ugpay.js (server) and test-ship-ugpay-ui.js (phone pages) notice when Uganda Pay starts crediting by itself, a Merchant ID leaks to members, a dial code is not checked,
the "I have paid" throttle / waiting cap / older-order closing is lost, an approved payment is not told at once, the Deposit sheet loses its button, the phone Back button
stops closing only Uganda Pay, or a box changes size?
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
S, U, M = 'server.js', 'user-src/index.html', 'user-src/original_module.js'
MUT = [
 ('control (no change)', S, lambda t: t, 'S'),
 ('"I have paid" does not file the order for review', S, swap("if (d.status === 'pending' && claim) {\n      // At most a few", "if (d.status === 'pending' && claim && false) {\n      // At most a few"), 'S'),
 ('"I have paid" credits the wallet by itself', S, swap("      d = (await depRef.get()).data();\n      if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    }\n    const waitingNow", "      if (updated) await creditDeposit(await depRef.get(), 'auto');\n      d = (await depRef.get()).data();\n      if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    }\n    const waitingNow"), 'S'),
 ('the Merchant ID is sent in the public settings', S, swap("ugandaPay: ugpayKinds.length > 0, ugandaPayKinds: ugpayKinds,", "ugandaPay: ugpayKinds.length > 0, ugandaPayKinds: ugpayKinds, ugandaPayCode: (typeof ugpayAll !== 'undefined' ? '' : '52654001'),"), 'S'),
 ('any characters pass as a dial code', S, swap("function ugpayDialOk(t) { const s = String(t == null ? '' : t); return s.length > 0 && s.length <= 60 &&", "function ugpayDialOk(t) { const s = String(t == null ? '' : t); return true || s.length > 0 && s.length <= 60 &&"), 'S'),
 ('the waiting cap is gone', S, swap("const UGPAY_MAX_WAITING = 5;", "const UGPAY_MAX_WAITING = 5000;"), 'S'),
 ('a newer order does not close the older one', S, swap("for (const o of openSnap.docs) if (o.data().ugpay === true) await o.ref.updateIf(", "for (const o of []) if (o.data().ugpay === true) await o.ref.updateIf("), 'S'),
 ('the owner-approved payment is throttled instead of told at once', S, lambda t: t.replace("    const depRef = db.collection('pendingDeposits').doc(depId);\n    const snap = await depRef.get();\n    if (!snap.exists || snap.data().userId !== userId || snap.data().ugpay !== true) return res.status(404)", "    if (claim) { const k = userId + '|' + depId, last = _ugpayCheckAt.get(k) || 0; if (Date.now() - last < 4000) return res.json({ status: 'success', state: 'wait', message: 'Please wait a few seconds before checking again.' }); _ugpayCheckAt.set(k, Date.now()); }\n    const depRef = db.collection('pendingDeposits').doc(depId);\n    const snap = await depRef.get();\n    if (!snap.exists || snap.data().userId !== userId || snap.data().ugpay !== true) return res.status(404)", 1), 'U'),
 ('the Deposit sheet loses the Uganda Pay button', M, swap("${s.ugandaPay ? '<button class=\"sp-go alt ugp-btn\"", "${false ? '<button class=\"sp-go alt ugp-btn\""), 'U'),
 ('the phone Back button no longer closes Uganda Pay', M, swap("if (window.ugpHandlePop && window.ugpHandlePop(ev)) return;", ""), 'U'),
 ('a reopened order is not resumed', M, swap("try { const o = JSON.parse(localStorage.getItem(UGP_LS) || 'null');", "try { const o = JSON.parse('null');"), 'U'),
 ('the Pay button is 48 high', U, swap("height:42.7px;margin-top:13.6px;", "height:48px;margin-top:13.6px;"), 'U'),
 ('the operator control is 54 high', U, swap(".ugp-seg{display:flex;gap:4.6px;margin-top:7.3px;height:48px;", ".ugp-seg{display:flex;gap:4.6px;margin-top:7.3px;height:54px;"), 'U'),
 ('the Merchant ID box is 60 high', U, swap("display:flex;align-items:center;justify-content:space-between;height:51.4px;", "display:flex;align-items:center;justify-content:space-between;height:60px;"), 'U'),
 ('the header card is 60 high', U, swap(".ugp-hd{display:flex;align-items:center;height:52px;", ".ugp-hd{display:flex;align-items:center;height:60px;"), 'U'),
]
def main():
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn, which in MUT:
            full = os.path.join(ROOT, path); binary = False
            orig = None if binary else open(full).read()
            try:
                if binary: fn(None)
                else: open(full, 'w').write(fn(orig))
                b = sh('node', 'build-core.js'); b2 = sh('node', 'build-admin.js')
                if b.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b.stderr + b2.stderr)[-80:])); continue
                r = sh('node', 'test-ship-ugpay.js') if which == 'S' else sh('node', 'test-ship-ugpay-ui.js')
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

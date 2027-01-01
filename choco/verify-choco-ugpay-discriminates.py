#!/usr/bin/env python3
"""Do test-choco-ugpay.js (server), test-choco-ugpay-admin.js (panel) and test-choco-ugpay-ui.js (phone pages) notice when Uganda Pay starts crediting by itself, a Merchant ID leaks to members,
a Cote d'Ivoire member can use it, a non-owner can change it, a dial code is not checked, the "I have paid" throttle / waiting cap / older-order closing is lost, an approved payment is not told at once,
the Deposit page loses its button or shows it to the wrong country, the phone Back button stops closing only Uganda Pay, or a box changes size?
Each mutation breaks one thing in the SOURCE, the app and panel are rebuilt, and the test must FAIL. The first mutation changes nothing (control, must PASS).
Everything is restored afterwards (sources and the built user/ and admin/ folders)."""
import os, shutil, subprocess, sys, tempfile
ROOT = os.path.dirname(os.path.abspath(__file__))
def sh(*a, t=290): return subprocess.run(a, cwd=ROOT, capture_output=True, text=True, timeout=t, env=dict(os.environ))
def swap(old, new):
    def f(t):
        assert t.count(old) == 1, 'anchor not unique/missing: ' + old[:70] + ' x%d' % t.count(old)
        return t.replace(old, new)
    return f
S, U, C, A, K = 'server.js', 'user-src/app.css', 'user-src/ui/00-core.js', 'admin-src/index.html', 'user-src/ui/40-money.js'
P = 'user-src/ui/45-ugpay.js'
MUT = [
 ('control (no change)', S, lambda t: t, 'S'),
 ('"I have paid" does not file the order for review', S, swap("if (d.status === 'pending' && claim) {\n      // At most a few", "if (d.status === 'pending' && claim && false) {\n      // At most a few"), 'S'),
 ('"I have paid" credits the wallet by itself', S, swap("      d = (await depRef.get()).data();\n      if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    }\n    const waitingNow",
     "      if (updated) await creditDeposit(await depRef.get());\n      d = (await depRef.get()).data();\n      if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    }\n    const waitingNow"), 'S'),
 ('the Merchant ID is sent in the public settings', S, swap("ugandaPay: ugpayKinds.length > 0, ugandaPayKinds: ugpayKinds,", "ugandaPay: ugpayKinds.length > 0, ugandaPayKinds: ugpayKinds, ugandaPayCode: '0772123456',"), 'S'),
 ('any characters pass as a dial code', S, swap("function ugpayDialOk(t) { const s = String(t == null ? '' : t); return s.length > 0 && s.length <= 60 &&", "function ugpayDialOk(t) { const s = String(t == null ? '' : t); return true || s.length > 0 && s.length <= 60 &&"), 'S'),
 ('the waiting cap is gone', S, swap("const UGPAY_MAX_WAITING = 5;", "const UGPAY_MAX_WAITING = 5000;"), 'S'),
 ('a newer order does not close the older one', S, swap("for (const o of openSnap.docs) if (o.data().ugpay === true) await o.ref.updateIf(", "for (const o of []) if (o.data().ugpay === true) await o.ref.updateIf("), 'S'),
 ('the owner-approved payment is throttled instead of told at once', S, swap("    let d = snap.data();\n    if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    if (d.status === 'failed') {",
     "    let d = snap.data();\n    if (claim) { const k0 = userId + '|' + depId, l0 = _ugpayCheckAt.get(k0) || 0; if (Date.now() - l0 < 4000) return res.json({ status: 'success', state: 'wait', message: 'Please wait a few seconds before checking again.' }); }\n    if (depositFullyCredited(d)) return res.json({ status: 'success', state: 'credited', amount: d.amount, reference: d.ref });\n    if (d.status === 'failed') {"), 'S'),
 ('"I have paid" is not slowed down at all', S, swap("      if (Date.now() - last < 4000) return res.json({ status: 'success', state: 'wait',", "      if (false && Date.now() - last < 4000) return res.json({ status: 'success', state: 'wait',"), 'S'),
 ('a Cote d\'Ivoire member can order', S, swap("if (!isUgandaNow()) return res.status(400).json({ status: 'error', message: 'This payment option is not available right now.' });", ""), 'S'),
 ('a Cote d\'Ivoire panel can save a Merchant ID', S, swap("if (!isUgandaNow()) return res.status(400).json({ status: 'error', message: 'Uganda Pay exists only for Uganda. Switch the panel to Uganda first.' });\n    const b = req.body || {};\n    const kind", "const b = req.body || {};\n    const kind") if False else (lambda t: t.replace("if (!isUgandaNow()) return res.status(400).json({ status: 'error', message: 'Uganda Pay exists only for Uganda. Switch the panel to Uganda first.' });", "", 1)), 'S'),
 ('a staff member (not the owner) can save a Merchant ID', S, lambda t: t.replace("app.post('/admin/ugpay/save', async (req, res) => {\n  if (!verifyOwner(req))", "app.post('/admin/ugpay/save', async (req, res) => {\n  if (!verifyAdmin(req))", 1), 'S'),
 ('another member can read this order', S, swap("if (!snap.exists || snap.data().userId !== userId || snap.data().ugpay !== true) return res.status(404)", "if (!snap.exists || snap.data().ugpay !== true) return res.status(404)"), 'S'),
 ('an Airtel number can be saved as the MTN one (no network check)', S, swap("n && (UGPAY_NUM_PREFIX[kind] || []).includes(n.slice(0, 3)) ? n : ''", "n ? n : ''"), 'S'),
 ('the MTN default dial code is the old merchant one', S, swap("mtn: '*165*1*1#', airtel: '*185*1#'", "mtn: '*165*3*{merchant}*{amount}*1#', airtel: '*185*1#'"), 'S'),
 ('the Airtel default dial code is the old one', S, swap("mtn: '*165*1*1#', airtel: '*185*1#'", "mtn: '*165*1*1#', airtel: '*185*9#'"), 'S'),
 ('page: Airtel shows the MTN steps (no reason-for-sending step)', 'user-src/ui/45-ugpay.js', swap("kind === 'airtel' ? ['h1', 'hNum', 'hAmt', 'hReason', 'hName', 'hPin', 'hOk'] :", "false ? [] :"), 'U'),
 ('any number is accepted as the payment number', S, lambda t: t.replace("if (!merchantCode) return res.status(400)", "if (false) return res.status(400)", 1), 'S'),
 ('the public settings stop saying Uganda Pay is on', S, swap("ugandaPay: ugpayKinds.length > 0, ugandaPayKinds: ugpayKinds,", "ugandaPay: false, ugandaPayKinds: ugpayKinds,"), 'S'),
 ('the Deposit page loses its way to Uganda Pay (Continue does nothing)', K, swap("  if (DEP.method === 'mm' && depUgOnly()) return openUgPay();\n", ""), 'U'),
 ('a Cote d\'Ivoire member is shown Uganda Pay on the Deposit page', K, swap("function depUgOnly(){ const s = uiSet(); return REGION.key === 'ug' && s.gatewayRecharge !== true && s.manualPay !== true; }", "function depUgOnly(){ const s = uiSet(); return s.gatewayRecharge !== true && s.manualPay !== true; }"), 'U'),
 ('the operators are offered outside Uganda', P, swap("function ugpKinds(){ if (REGION.key !== 'ug') return [];", "function ugpKinds(){ if (false) return [];"), 'U'),
 ('the phone Back button no longer closes Uganda Pay', C, swap("if (window.ugpHandlePop && window.ugpHandlePop(ev)) return;", ""), 'U'),
 ('a reopened order is not resumed', P, swap("try { const o = JSON.parse(localStorage.getItem(UGP_LS) || 'null');", "try { const o = JSON.parse('null');"), 'U'),
 ('the credited page does not go Home', P, swap("try { uiGo('home', null, { replace: true }); } catch (_) {}", ""), 'U'),
 ('the Pay button is 48 high', U if False else 'user-src/app.css', swap("height:42.7px;margin-top:13.6px;", "height:48px;margin-top:13.6px;"), 'U'),
 ('the operator control is 54 high', 'user-src/app.css', swap(".ugp-seg{display:flex;gap:4.6px;margin-top:7.3px;height:48px;", ".ugp-seg{display:flex;gap:4.6px;margin-top:7.3px;height:54px;"), 'U'),
 ('the Merchant ID box is 60 high', 'user-src/app.css', swap("display:flex;align-items:center;justify-content:space-between;height:51.4px;", "display:flex;align-items:center;justify-content:space-between;height:60px;"), 'U'),
 ('the header card is 60 high', 'user-src/app.css', swap(".ugp-hd{display:flex;align-items:center;height:52px;", ".ugp-hd{display:flex;align-items:center;height:60px;"), 'U'),
 ('the Uganda Pay tab shows for Cote d\'Ivoire', A, swap("ugTab.classList.toggle('hidden', SESSION_ROLE !== 'owner' || ADMIN_REGION !== 'ug');", "ugTab.classList.toggle('hidden', SESSION_ROLE !== 'owner');"), 'A'),
 ('the Recharges card loses its Uganda Pay label', A, swap("isManual && d.ugpay ? `Uganda Pay<br>", "isManual && false ? `Uganda Pay<br>"), 'A'),
 ('opening Uganda Pay shows no loader first', P, swap("  _ugp.opening = true; _ugp.loading = true; ugpRender();\n  const t0 = Date.now();", "  ugpRender();\n  const t0 = Date.now();"), 'U'),
 ('the opening loader never goes away', P, swap("  _ugp.loading = false; _ugp.opening = false;\n  if (!_ugp.on) return;\n  if (sv && Number(sv.amount) === Number(amount)) {", "  if (!_ugp.on) return;\n  if (sv && Number(sv.amount) === Number(amount)) {"), 'U'),
 ('the opening loader asks the server although there is no earlier order', P, swap("  let r = null;\n  if (sv && Number(sv.amount) === Number(amount)) r = await post('/deposit/ugpay/check', { depositId: sv.id });", "  let r = await post('/deposit/ugpay/check', { depositId: sv ? sv.id : 0 });"), 'U'),
 ('the opening loader leaves the page behind without its Loading card', P, swap("(_ugp.loading ? '<div class=\"ugp-spin' + (_ugp.opening", "(false ? '<div class=\"ugp-spin' + (_ugp.opening"), 'U'),
 ('the opening loader draws the amount card behind it', P, swap("function ugpFormHtml(){\n  return (_ugp.opening ? '' : ", "function ugpFormHtml(){\n  return (false ? '' : "), 'U'),
 ('the opening card is the full form height', 'user-src/app.css', swap(".ugp-spin.op{height:180px;", ".ugp-spin.op{height:268px;"), 'U'),
 ('the page behind the opening loader is not faded', 'user-src/app.css', swap(".ugp-wrap.op{opacity:.5;}", ".ugp-wrap.op{opacity:1;}"), 'U'),
 ('the header picture shows while the page opens', 'user-src/app.css', swap(".ugp-hd.op .ugp-flag{visibility:hidden;}", ".ugp-hd.op .ugp-flag{visibility:visible;}"), 'U'),
 ('"Off" is saved as On', A, swap("active: box.querySelector('.ugpOn').value === 'true' }", "active: true }"), 'A'),
]
TESTS = {'S': 'test-choco-ugpay.js', 'U': 'test-choco-ugpay-ui.js', 'A': 'test-choco-ugpay-admin.js'}
def main():
    only = sys.argv[1:]   # optional: names (or parts of names) of the mutations to run; the control always runs
    muts = [m for i, m in enumerate(MUT) if i == 0 or not only or any(o in m[0] for o in only)]
    keep = tempfile.mkdtemp()
    for d in ('user', 'admin'): shutil.copytree(os.path.join(ROOT, d), os.path.join(keep, d))
    results = []
    try:
        for name, path, fn, which in muts:
            full = os.path.join(ROOT, path); orig = open(full, encoding='utf8').read()
            try:
                open(full, 'w', encoding='utf8').write(fn(orig))
                if which != 'S':
                    b = sh('node', 'build-core.js'); b2 = sh('node', 'build-admin.js')
                    if b.returncode or b2.returncode: results.append((name, 'BUILD-FAIL', (b.stderr + b2.stderr)[-80:])); continue
                r = sh('node', TESTS[which])
                last = ((r.stdout + r.stderr).strip().splitlines() or [''])
                results.append((name, 'PASSED' if r.returncode == 0 else 'CAUGHT', ([l for l in last if 'FAIL' in l or 'Error' in l][:1] or [''])[0][:90] if r.returncode else ''))
            finally:
                open(full, 'w', encoding='utf8').write(orig)
    finally:
        for d in ('user', 'admin'):
            shutil.rmtree(os.path.join(ROOT, d)); shutil.copytree(os.path.join(keep, d), os.path.join(ROOT, d))
        shutil.rmtree(keep)
    bad = 0
    for name, st, why in results:
        good = (st == 'PASSED') if name.startswith('control') else (st == 'CAUGHT')
        bad += 0 if good else 1
        print('%-4s %-9s %-68s %s' % ('ok' if good else 'BAD', st, name, why))
    print('control must pass, every mutation must be caught ->', 'ALL GOOD' if not bad else '%d PROBLEM(S)' % bad)
    sys.exit(1 if bad else 0)
main()
